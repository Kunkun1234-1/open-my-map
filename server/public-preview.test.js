import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';

for (const enableAdmin of [false, true]) test(`public origin keeps admin ${enableAdmin ? 'session-protected when enabled' : 'hidden by default'} and excludes demo credentials`, { timeout: 20000 }, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'map-preview-test-'));
  const env = {
    ...process.env, PORT: '0', OPEN_MY_MAP_PUBLIC_PREVIEW: '1', OPEN_MY_MAP_ADMIN_KEY: 'test-preview-admin',
    OPEN_MY_MAP_ENABLE_ADMIN: enableAdmin ? '1' : '0',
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
  assert.equal((await post('/api/auth/register', { ...identity, role: 'admin' })).status, 201);
  const login = await post('/api/auth/login', identity);
  assert.equal(login.status, 200);
  const account = await login.json();
  assert.equal(account.user.role, 'editor');
  const headers = { authorization: 'Bearer ' + account.sessionId, 'x-admin-key': env.OPEN_MY_MAP_ADMIN_KEY };
  assert.deepEqual(await (await fetch(origin + '/api/maps', { headers })).json(), []);
  assert.equal((await fetch(origin + '/data/public-preview/storage/maps.sqlite', { headers })).status, 404);
  const adminRoutes = ['/api/admin/stats', '/api/admin/users', '/api/admin/projects', '/api/admin/maps', '/api/admin/backup'];
  if (!enableAdmin) {
    for (const route of ['/admin', ...adminRoutes]) {
      assert.equal((await fetch(origin + route, { headers })).status, 404, route);
    }
  } else {
    for (const route of adminRoutes) {
      assert.equal((await fetch(origin + route)).status, 401, route);
      assert.equal((await fetch(origin + route, { headers: { 'x-admin-key': env.OPEN_MY_MAP_ADMIN_KEY } })).status, 401, route);
      assert.equal((await fetch(origin + route, { headers })).status, 403, route);
    }
    const db = new DatabaseSync(env.DB_PATH);
    try {
      db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(account.user.id);
      for (const route of adminRoutes) {
        assert.equal((await fetch(origin + route, { headers })).status, 200, route);
      }
      db.prepare("UPDATE users SET status = 'disabled' WHERE id = ?").run(account.user.id);
      assert.equal((await fetch(origin + '/api/admin/stats', { headers })).status, 401);
      db.prepare("UPDATE users SET status = 'active', role = 'editor' WHERE id = ?").run(account.user.id);
      assert.equal((await fetch(origin + '/api/admin/stats', { headers })).status, 403);
    } finally {
      db.close();
    }
  }
  assert.equal((await post('/api/auth/login', { email: 'admin@openmymap.local', password: 'admin123' })).status, 401);
});
