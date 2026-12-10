import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { detailFontSizes, featureDetailFontSize, featureDetailTextStyle, featureDetailImageStyle, getFeatureDetailCanvasCards, getFeatureDetailPhotos, removeDetailCard } from '../shared/feature-details.js';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('numeric font sizes retain legacy rendering and reserve space for larger text', () => {
  assert.equal(featureDetailFontSize('small'), 11.5);
  assert.equal(featureDetailFontSize(undefined), 14);
  assert.deepEqual(featureDetailTextStyle({ size: 'heading' }), featureDetailTextStyle({ size: 21 }));
  assert.deepEqual(featureDetailTextStyle({ size: 'body' }), featureDetailTextStyle({ size: 14 }));
  const blocks = [{ id: 'first', type: 'text', text: 'Hello' }, { id: 'next', type: 'text', text: 'Next' }];
  let bottom = 0;
  for (const size of detailFontSizes) {
    assert.equal(featureDetailFontSize(size), size);
    const [, next] = getFeatureDetailCanvasCards([{ ...blocks[0], size }, blocks[1]]);
    assert.ok(next.position.y > bottom);
    bottom = next.position.y;
  }
});

test('automatic layout makes room for a cropped portrait and a heading', () => {
  const heading = { id: 'title', type: 'text', text: 'A short title', size: 'heading' };
  const photo = { attachmentId: 1, caption: '', aspect: 'portrait' };
  const blocks = [heading, { id: 'photo', type: 'images', images: [photo] }, { id: 'note', type: 'text', text: 'Next' }];
  const [title, image, note] = getFeatureDetailCanvasCards(blocks, new Map([['photo:0', 0.5]]));
  const [body, afterBody] = getFeatureDetailCanvasCards([{ ...heading, size: 'body' }, blocks[1]]);
  assert.equal(title.position.y, body.position.y);
  assert.ok(image.position.y > afterBody.position.y);
  assert.ok(note.position.y >= image.position.y + image.position.width * 4 / 3);
  assert.deepEqual(featureDetailImageStyle({}), {});
  assert.deepEqual(featureDetailImageStyle({ aspect: 'original' }), { aspectRatio: 'auto', objectFit: 'contain' });
});

async function startServer(directory) {
  const probe = net.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: repoDir,
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: path.join(directory, 'details.sqlite'),
      UPLOAD_DIR: path.join(directory, 'uploads'),
      UPLOAD_TEMP_DIR: path.join(directory, 'upload-temp'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Server startup timed out: ${output}`)), 10_000);
    const done = (error) => {
      clearTimeout(timeout);
      child.off('error', done);
      child.off('exit', exited);
      if (error) reject(error); else resolve();
    };
    const exited = (code) => done(new Error(`Server exited (${code}): ${output}`));
    child.once('error', done);
    child.once('exit', exited);
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.stdout.on('data', (chunk) => {
      output += chunk;
      if (output.includes('Open My Map server listening')) done();
    });
  }).catch((error) => { child.kill(); throw error; });
  return { child, url: `http://127.0.0.1:${port}`, wsUrl: `ws://127.0.0.1:${port}/ws` };
}

function waitForMessage(socket, predicate) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Realtime feature update did not arrive')), 3000);
    const listener = (raw) => {
      const message = JSON.parse(String(raw));
      if (!predicate(message)) return;
      clearTimeout(timeout);
      socket.off('message', listener);
      resolve(message);
    };
    socket.on('message', listener);
  });
}

test('feature detail blocks persist, validate, share, restore and prune deleted media', { timeout: 35_000 }, async (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'omm-detail-blocks-'));
  let server;
  let socket;
  try {
    server = await startServer(directory);
    const request = async (method, endpoint, session, body) => {
      const headers = session ? { authorization: `Bearer ${session}` } : {};
      if (body !== undefined && !(body instanceof FormData)) headers['content-type'] = 'application/json';
      const response = await fetch(`${server.url}${endpoint}`, {
        method,
        headers,
        body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, value: response.status === 204 ? null : await response.json() };
    };
    const account = (await request('POST', '/api/auth/register', null, {
      name: 'detail-owner', email: 'detail-owner@example.com', password: 'secret1',
    })).value;
    const project = (await request('POST', '/api/projects', account.sessionId, { name: 'Detail project' })).value;
    const map = (await request('POST', '/api/maps', account.sessionId, { name: 'Detail map', projectId: project.id })).value;
    const mapEndpoint = `/api/maps/${map.id}`;
    const layerId = map.layers[0].id;
    const point = { type: 'Point', coordinates: [121.47, 31.23] };
    const created = await request('POST', `/api/layers/${layerId}/features`, account.sessionId, {
      name: 'Story place', description: 'Legacy summary stays', geometry: point,
      detail_blocks: [{ id: 'intro', type: 'text', text: 'Opening paragraph' }],
    });
    assert.equal(created.status, 201);
    const featureId = created.value.createdFeatureId;
    const feature = (value, id) => value.layers.flatMap((layer) => layer.features).find((item) => item.id === id);
    assert.deepEqual(feature(created.value, featureId).detail_blocks, [{ id: 'intro', type: 'text', text: 'Opening paragraph' }]);
    assert.equal(feature(created.value, featureId).description, 'Opening paragraph');
    assert.equal(Object.hasOwn(feature(created.value, featureId), 'detail_blocks_json'), false);

    const directDb = new DatabaseSync(path.join(directory, 'details.sqlite'));
    directDb.prepare('UPDATE features SET description = ? WHERE id = ?').run('Stale legacy summary', featureId);
    directDb.close();
    assert.equal(feature((await request('GET', mapEndpoint, account.sessionId)).value, featureId).description, 'Opening paragraph');
    const unchangedDb = new DatabaseSync(path.join(directory, 'details.sqlite'), { readOnly: true });
    assert.equal(unchangedDb.prepare('SELECT description FROM features WHERE id = ?').get(featureId).description, 'Stale legacy summary');
    unchangedDb.close();

    const other = await request('POST', `/api/layers/${layerId}/features`, account.sessionId, { name: 'Other place', geometry: point });
    const otherFeatureId = other.value.createdFeatureId;
    assert.equal(feature(other.value, otherFeatureId).detail_blocks, null);
    const legacyOnly = await request('PATCH', `/api/features/${otherFeatureId}`, account.sessionId, { description: 'Legacy-only edit' });
    assert.equal(feature(legacyOnly.value, otherFeatureId).description, 'Legacy-only edit');
    assert.equal(feature(legacyOnly.value, otherFeatureId).detail_blocks, null);

    const dividers = ['solid', 'dashed'].map((line) => ({
      id: line, type: 'divider', line, canvas: { x: 40, y: 300, width: 700 },
    }));
    const rules = await request('PATCH', `/api/features/${otherFeatureId}`, account.sessionId, { detail_blocks: dividers });
    assert.equal(rules.status, 200);
    assert.deepEqual(feature(rules.value, otherFeatureId).detail_blocks, dividers);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfZkAAAAASUVORK42CYII=', 'base64');
    const uploadImages = async (id, names) => {
      const form = new FormData();
      for (const name of names) form.append('files', new Blob([png], { type: 'image/png' }), name);
      const result = await request('POST', `/api/features/${id}/attachments`, account.sessionId, form);
      assert.equal(result.status, 201);
      return feature(result.value, id).attachments;
    };
    const images = await uploadImages(featureId, ['old-street.png', 'today.png']);
    const otherImage = (await uploadImages(otherFeatureId, ['other.png']))[0];
    const videoForm = new FormData();
    const mp4 = Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex');
    videoForm.append('files', new Blob([mp4], { type: 'video/mp4' }), 'clip.mp4');
    const videoUpload = await request('POST', `/api/features/${featureId}/attachments`, account.sessionId, videoForm);
    assert.equal(videoUpload.status, 201);
    const video = feature(videoUpload.value, featureId).attachments.find((attachment) => attachment.kind === 'video');
    const blocks = [
      { id: 'paragraph_1', type: 'text', text: 'The street changed over time.', size: 'heading', align: 'center', canvas: { x: 40, y: 60, width: 560, z: 2 }, runs: [
        { text: 'The street ', bold: true },
        { text: 'changed', italic: true, underline: true },
        { text: ' over time.' },
      ] },
      { id: 'pair-1', type: 'images', images: [
        { attachmentId: images[0].id, caption: 'Then · 1986', width: 70, aspect: 'landscape', fit: 'contain', canvas: { x: 380, y: 250, width: 520, z: 4 } },
        { attachmentId: images[1].id, caption: 'Now · 2026', width: 100, aspect: 'portrait', fit: 'cover', canvas: { x: 60, y: 650, width: 420 } },
      ] },
      { id: 'ending', type: 'text', text: 'A final note.', size: 32, align: 'right', font: 'serif', color: '#283749', background: '#fff4db', lineHeight: 1.8, lineWidth: 80, canvas: { x: 460, y: 1040, width: 480, z: 5 } },
    ];

    socket = new WebSocket(`${server.wsUrl}?token=${account.sessionId}`);
    await once(socket, 'open');
    socket.send(JSON.stringify({ type: 'join', mapId: map.id }));
    await waitForMessage(socket, (message) => message.type === 'joined');
    const realtime = waitForMessage(socket, (message) => message.action === 'feature.updated' && message.entity?.id === featureId);
    const updated = await request('PATCH', `/api/features/${featureId}`, account.sessionId, { detail_blocks: blocks });
    assert.equal(updated.status, 200);
    assert.deepEqual(feature(updated.value, featureId).detail_blocks, blocks);
    assert.equal(feature(updated.value, featureId).description, 'The street changed over time.');
    const realtimeFeature = (await realtime).entity;
    assert.deepEqual(realtimeFeature.detail_blocks, blocks);
    assert.equal(realtimeFeature.description, 'The street changed over time.');

    const staleVersion = realtimeFeature.version - 1;
    const conflict = await request('PATCH', `/api/features/${featureId}`, account.sessionId, {
      detail_blocks: [{ id: 'conflict', type: 'text', text: 'Must not save' }], expectedVersion: staleVersion,
    });
    assert.equal(conflict.status, 409);
    assert.deepEqual(conflict.value.latest.detail_blocks, blocks);

    const share = await request('POST', `${mapEndpoint}/share`, account.sessionId, { access: 'view' });
    const shared = await request('GET', `/api/public/${share.value.token}`, null);
    assert.deepEqual(feature(shared.value, featureId).detail_blocks, blocks);
    assert.equal(feature(shared.value, featureId).description, 'The street changed over time.');
    assert.equal(feature(shared.value, featureId).attachments.length, 3);

    const legacyDescriptionUpdate = await request('PATCH', `/api/features/${featureId}`, account.sessionId, {
      description: 'Edited through the old description field',
    });
    assert.equal(feature(legacyDescriptionUpdate.value, featureId).description, 'Edited through the old description field');
    assert.deepEqual(feature(legacyDescriptionUpdate.value, featureId).detail_blocks, [
      { id: blocks[0].id, type: 'text', text: 'Edited through the old description field', size: 'heading', align: 'center', canvas: blocks[0].canvas }, blocks[1], blocks[2],
    ]);
    const sameDescription = await request('PATCH', `/api/features/${featureId}`, account.sessionId, {
      detail_blocks: blocks,
    });
    const sameTextLegacyUpdate = await request('PATCH', `/api/features/${featureId}`, account.sessionId, {
      description: 'The street changed over time.',
    });
    assert.deepEqual(feature(sameTextLegacyUpdate.value, featureId).detail_blocks, feature(sameDescription.value, featureId).detail_blocks);
    const resetBlocks = await request('PATCH', `/api/features/${featureId}`, account.sessionId, {
      description: 'Ignored because blocks win', detail_blocks: blocks,
    });
    assert.deepEqual(feature(resetBlocks.value, featureId).detail_blocks, blocks);
    assert.equal(feature(resetBlocks.value, featureId).description, 'The street changed over time.');

    const imageOnly = [{ id: 'only-image', type: 'images', images: [{ attachmentId: images[0].id, caption: 'Kept' }] }];
    await request('PATCH', `/api/features/${featureId}`, account.sessionId, { detail_blocks: imageOnly });
    const addedIntro = await request('PATCH', `/api/features/${featureId}`, account.sessionId, { description: 'Added through legacy field' });
    assert.equal(feature(addedIntro.value, featureId).detail_blocks[0].text, 'Added through legacy field');
    assert.deepEqual(feature(addedIntro.value, featureId).detail_blocks[1], imageOnly[0]);
    await request('PATCH', `/api/features/${featureId}`, account.sessionId, { detail_blocks: imageOnly });
    const cleared = await request('PATCH', `/api/features/${featureId}`, account.sessionId, { description: '' });
    assert.deepEqual(feature(cleared.value, featureId).detail_blocks, imageOnly);
    assert.equal(feature(cleared.value, featureId).description, '');
    await request('PATCH', `/api/features/${featureId}`, account.sessionId, { detail_blocks: blocks });

    const checkpoint = await request('POST', `${mapEndpoint}/checkpoints`, account.sessionId, {});
    const changed = await request('PATCH', `/api/features/${featureId}`, account.sessionId, {
      detail_blocks: [{ id: 'replacement', type: 'text', text: 'Replacement' }],
      expectedFingerprint: checkpoint.value.fingerprint,
    });
    const restored = await request('POST', `${mapEndpoint}/restore-checkpoint`, account.sessionId, {
      token: checkpoint.value.token, expectedFingerprint: changed.value.contentFingerprint,
    });
    assert.equal(restored.status, 200);
    assert.deepEqual(feature(restored.value.map, featureId).detail_blocks, blocks);
    assert.equal(feature(restored.value.map, featureId).description, 'The street changed over time.');

    for (const detail_blocks of [
      'bad',
      [{ id: '', type: 'text', text: '' }],
      [{ id: 'duplicate', type: 'text', text: '' }, { id: 'duplicate', type: 'text', text: '' }],
      [{ id: 'too-long', type: 'text', text: 'x'.repeat(20_001) }],
      [{ id: 'bad-runs', type: 'text', text: 'hello', runs: [{ text: 'hell' }] }],
      [{ id: 'bad-run-format', type: 'text', text: 'hello', runs: [{ text: 'hello', bold: 'yes' }] }],
      [{ id: 'bad-size', type: 'text', text: 'a', size: null }],
      [{ id: 'bad-align', type: 'text', text: 'a', align: 'other' }],
      [{ id: 'too-many-runs', type: 'text', text: '', runs: Array.from({ length: 1001 }, () => ({ text: '' })) }],
      [{ id: 'bad-pair', type: 'images', images: [] }],
      [{ id: 'bad-fit', type: 'images', images: [{ attachmentId: images[0].id, caption: '', fit: false }] }],
      [{ id: 'bad-aspect', type: 'images', images: [{ attachmentId: images[0].id, caption: '', aspect: 'unknown' }] }],
      [{ id: 'too-many', type: 'images', images: [1, 2, 3].map((_, index) => ({ attachmentId: images[index % 2].id, caption: '' })) }],
      [{ id: 'foreign-image', type: 'images', images: [{ attachmentId: otherImage.id, caption: '' }] }],
      [{ id: 'video-is-not-image', type: 'images', images: [{ attachmentId: video.id, caption: '' }] }],
      [{ id: 'missing-image', type: 'images', images: [{ attachmentId: 999999, caption: '' }] }],
      [{ id: 'long-caption', type: 'images', images: [{ attachmentId: images[0].id, caption: 'x'.repeat(501) }] }],
      [{ id: 'small-image', type: 'images', images: [{ attachmentId: images[0].id, caption: '', width: 24 }] }],
      [{ id: 'large-image', type: 'images', images: [{ attachmentId: images[0].id, caption: '', width: 101 }] }],
      [{ id: 'rule', type: 'divider', line: 'double' }],
      [{ id: 'rule', type: 'divider', line: 'solid', canvas: { x: -10, y: 1, width: 800 } }],
      [{ id: 'color', type: 'text', text: 'note', color: 'url(example)' }],
      [{ id: 'line', type: 'text', text: 'note', lineHeight: 21 }],
      [{ id: 'float-image', type: 'images', images: [{ attachmentId: images[0].id, caption: '', width: 62.5 }] }],
      [{ id: 'bad-text-canvas-type', type: 'text', text: '', canvas: 'left' }],
      [{ id: 'bad-text-canvas-overflow', type: 'text', text: '', canvas: { x: 500, y: 0, width: 501 } }],
      [{ id: 'bad-text-canvas-negative', type: 'text', text: '', canvas: { x: -1, y: 0, width: 400 } }],
      [{ id: 'bad-text-canvas-float', type: 'text', text: '', canvas: { x: 40.5, y: 0, width: 400 } }],
      [{ id: 'bad-image-canvas-width', type: 'images', images: [{ attachmentId: images[0].id, caption: '', canvas: { x: 0, y: 0, width: 139 } }] }],
      [{ id: 'bad-image-canvas-y', type: 'images', images: [{ attachmentId: images[0].id, caption: '', canvas: { x: 0, y: 100001, width: 400 } }] }],
      [{ id: 'bad-image-canvas-z', type: 'images', images: [{ attachmentId: images[0].id, caption: '', canvas: { x: 0, y: 0, width: 400, z: 1000001 } }] }],
      ...[Array.from({ length: 61 }, (_, index) => ({ id: `block-${index}`, type: 'text', text: '' }))],
    ]) {
      assert.equal((await request('PATCH', `/api/features/${featureId}`, account.sessionId, { detail_blocks })).status, 400);
    }
    assert.equal((await request('PATCH', `/api/features/${featureId}`, account.sessionId, {
      description: 'x'.repeat(20_001),
    })).status, 400);
    assert.deepEqual(feature((await request('GET', mapEndpoint, account.sessionId)).value, featureId).detail_blocks, blocks);

    const deleted = await request('DELETE', `/api/attachments/${images[0].id}`, account.sessionId);
    assert.equal(deleted.status, 200);
    assert.deepEqual(feature(deleted.value, featureId).detail_blocks, [
      blocks[0],
      { id: 'pair-1', type: 'images', images: [blocks[1].images[1]] },
      blocks[2],
    ]);
    const deletedSecond = await request('DELETE', `/api/attachments/${images[1].id}`, account.sessionId);
    assert.deepEqual(feature(deletedSecond.value, featureId).detail_blocks, [blocks[0], blocks[2]]);
    const empty = await request('PATCH', `/api/features/${featureId}`, account.sessionId, { detail_blocks: [] });
    assert.deepEqual(feature(empty.value, featureId).detail_blocks, []);
    const legacy = await request('PATCH', `/api/features/${featureId}`, account.sessionId, { detail_blocks: null });
    assert.equal(feature(legacy.value, featureId).detail_blocks, null);
    assert.equal(feature(legacy.value, featureId).description, '');

    await t.test('quick upload places only images and respects the current layout and permissions', async () => {
      const endpoint = `/api/features/${featureId}`;
      const quickUpload = (session = account.sessionId, withVideo = false) => {
        const form = new FormData();
        form.append('placeInDetails', 'true');
        form.append('files', new Blob([png], { type: 'image/png' }), 'quick.png');
        if (withVideo) form.append('files', new Blob([mp4], { type: 'video/mp4' }), 'quick.mp4');
        return request('POST', `${endpoint}/attachments`, session, form);
      };
      const legacyUpload = await quickUpload();
      assert.equal(legacyUpload.status, 201);
      assert.equal(feature(legacyUpload.value, featureId).detail_blocks, null);
      await request('PATCH', endpoint, account.sessionId, { detail_blocks: [blocks[0]] });
      const staged = await uploadImages(featureId, ['staged.png']);
      assert.deepEqual(feature((await request('GET', mapEndpoint, account.sessionId)).value, featureId).detail_blocks, [blocks[0]]);
      const placed = await quickUpload(account.sessionId, true);
      assert.equal(placed.status, 201);
      const layout = feature(placed.value, featureId);
      assert.equal(layout.attachments.length, staged.length + 2);
      assert.equal(layout.detail_blocks.length, 2);
      assert.deepEqual(layout.detail_blocks[0], blocks[0]);
      const newImage = layout.attachments.find((a) => a.kind === 'image' && !staged.some((old) => old.id === a.id));
      assert.deepEqual(layout.detail_blocks[1].images, [{ attachmentId: newImage.id, caption: '' }]);
      const outsider = (await request('POST', '/api/auth/register', null, {
        name: 'detail-outsider', email: 'outsider@example.com', password: 'secret1',
      })).value;
      assert.equal((await quickUpload(outsider.sessionId)).status, 403);
      const almostFull = Array.from({ length: 59 }, (_, i) => ({ id: `block-${i}`, type: 'text', text: 'text' }));
      await request('PATCH', endpoint, account.sessionId, { detail_blocks: almostFull });
      const storedBefore = readdirSync(path.join(directory, 'uploads')).length;
      const simultaneous = await Promise.all([quickUpload(), quickUpload()]);
      assert.deepEqual(simultaneous.map((result) => result.status).sort(), [201, 409]);
      // A whole mixed batch is rejected once no image block fits.
      assert.equal((await quickUpload(account.sessionId, true)).status, 409);
      const final = feature((await request('GET', mapEndpoint, account.sessionId)).value, featureId);
      assert.deepEqual(final.detail_blocks.slice(0, 59), almostFull);
      assert.equal(final.detail_blocks.length, 60);
      assert.equal(final.attachments.length, layout.attachments.length + 1);
      assert.equal(readdirSync(path.join(directory, 'uploads')).length, storedBefore + 1);
      assert.deepEqual(readdirSync(path.join(directory, 'upload-temp')), []);
    });
  } finally {
    socket?.close();
    if (server?.child && server.child.exitCode === null) {
      const exited = once(server.child, 'exit');
      server.child.kill();
      await exited;
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

test('popup photos track saved placements, including repeated photos and empty layouts', () => {
  const attachments = [1, 2, 3].map((id) => ({ id, kind: 'image' }));
  const ids = (detail_blocks) => getFeatureDetailPhotos({ attachments, detail_blocks }).map((photo) => photo.id);
  const image = (attachmentId, y) => ({ attachmentId, caption: '', canvas: { x: 50, y, width: 400 } });
  const blocks = [
    { id: 'pair', type: 'images', images: [image(1, 300), image(2, 100)] },
    { id: 'repeat', type: 'images', images: [image(1, 200)] },
  ];
  assert.deepEqual(ids(undefined), [1, 2, 3]);
  assert.deepEqual(ids([]), []);
  assert.deepEqual(ids(blocks), [2, 1, 1]);
  assert.deepEqual(ids(removeDetailCard(blocks, 'pair', 0)), [2, 1]);
  assert.deepEqual(ids(removeDetailCard(blocks, 'repeat', 0)), [2, 1]);
  assert.equal(attachments.length, 3);
});
