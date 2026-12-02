import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';

test('public origin handles accounts and does not serve management routes or demo credentials', { timeout: 20000 }, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'map-preview-test-'));
  const env = {
    ...process.env, PORT: '0', OPEN_MY_MAP_PUBLIC_PREVIEW: '1', OPEN_MY_MAP_ADMIN_KEY: 'test-preview-admin',
    DB_PATH: path.join(dir, 'preview.sqlite'), UPLOAD_DIR: dir, UPLOAD_TEMP_DIR: dir,
    COVER_DIR: dir, AVATAR_DIR: dir, HOME_BACKGROUND_DIR: dir,
  };
  const child = spawn(process.execPath, ['server/index.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, 'exit');
      child.kill();
      await exit;
    }
    await rm(dir, { recursive: true, force: true });
  });
  let origin;
  for await (const line of createInterface({ input: child.stdout })) {
    origin = line.match(/listening on (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
    if (origin) break;
  }
  assert.ok(origin);
  const post = (route, body) => fetch(origin + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const identity = { name: 'Preview user', email: 'visitor@example.invalid', password: 'preview-test-password' };
  assert.equal((await post('/api/auth/register', identity)).status, 201);
  const login = await post('/api/auth/login', identity);
  assert.equal(login.status, 200);
  const account = await login.json();
  assert.equal(account.user.role, 'editor');
  const headers = { authorization: 'Bearer ' + account.sessionId, 'x-admin-key': env.OPEN_MY_MAP_ADMIN_KEY };
  assert.deepEqual(await (await fetch(origin + '/api/maps', { headers })).json(), []);
  for (const route of ['/admin', '/api/admin/stats', '/api/admin/backup', '/data/public-preview/storage/maps.sqlite']) {
    assert.equal((await fetch(origin + route, { headers })).status, 404, route);
  }
  assert.equal((await post('/api/auth/login', { email: 'admin@openmymap.local', password: 'admin123' })).status, 401);
});
