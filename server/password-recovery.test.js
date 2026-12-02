import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  changePassword,
  loginWithEmail,
  registerUser,
  requestPasswordReset,
  resetPasswordWithToken,
} from './auth.js';
import { db } from './db.js';
import { buildPasswordResetUrl, getPasswordResetDelivery } from './password-reset-mail.js';

const fakeReq = () => ({
  get: () => '',
  socket: { remoteAddress: '127.0.0.1' },
});

function uniqueEmail(label) {
  return `${label}_${Date.now()}_${crypto.randomBytes(5).toString('hex')}@example.com`;
}

function cleanupUser(userId) {
  db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
}

test('password recovery remains unavailable while the reset domain or mail settings are blank', async () => {
  const previous = {
    apiKey: process.env.RESEND_API_KEY,
    from: process.env.PASSWORD_RESET_FROM,
    baseUrl: process.env.PASSWORD_RESET_BASE_URL,
  };
  delete process.env.RESEND_API_KEY;
  delete process.env.PASSWORD_RESET_FROM;
  delete process.env.PASSWORD_RESET_BASE_URL;
  const account = registerUser({ name: '未配置域名', email: uniqueEmail('reset_unconfigured'), password: 'secret1' }, fakeReq());
  try {
    assert.equal(getPasswordResetDelivery(), null);
    await assert.rejects(
      requestPasswordReset(account.user.email),
      (error) => error.status === 503 && error.code === 'PASSWORD_RESET_UNAVAILABLE',
    );
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM password_reset_tokens WHERE user_id = ?').get(account.user.id).count, 0);
  } finally {
    if (previous.apiKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = previous.apiKey;
    if (previous.from === undefined) delete process.env.PASSWORD_RESET_FROM; else process.env.PASSWORD_RESET_FROM = previous.from;
    if (previous.baseUrl === undefined) delete process.env.PASSWORD_RESET_BASE_URL; else process.env.PASSWORD_RESET_BASE_URL = previous.baseUrl;
    cleanupUser(account.user.id);
  }
});

test('password reset request does not reveal unknown or disabled accounts', async () => {
  const unknownDeliveries = [];
  const unknownResult = await requestPasswordReset(uniqueEmail('reset_missing'), {
    deliver: (...args) => unknownDeliveries.push(args),
    ipAddress: `unknown-${crypto.randomUUID()}`,
  });
  assert.deepEqual(unknownResult, { ok: true });
  assert.deepEqual(unknownDeliveries, []);

  const account = registerUser({ name: '停用账号', email: uniqueEmail('reset_disabled'), password: 'secret1' }, fakeReq());
  try {
    db.prepare("UPDATE users SET status = 'disabled' WHERE id = ?").run(account.user.id);
    const deliveries = [];
    const result = await requestPasswordReset(account.user.email.toUpperCase(), {
      deliver: (...args) => deliveries.push(args),
      ipAddress: `disabled-${crypto.randomUUID()}`,
    });
    assert.deepEqual(result, { ok: true });
    assert.deepEqual(deliveries, []);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM password_reset_tokens WHERE user_id = ?').get(account.user.id).count, 0);
  } finally {
    cleanupUser(account.user.id);
  }
});

test('malformed recipient input remains neutral and never reaches the mail provider', async () => {
  const deliveries = [];
  const malformed = [
    '',
    'not-an-email',
    `line-break-${crypto.randomUUID()}@example.com\r\nBcc: other@example.com`,
    `first-${crypto.randomUUID()}@example.com,second@example.com`,
    `${'x'.repeat(5000)}@example.com`,
  ];
  for (const [index, email] of malformed.entries()) {
    assert.deepEqual(await requestPasswordReset(email, {
      deliver: (...args) => deliveries.push(args),
      ipAddress: `malformed-${index}-${crypto.randomUUID()}`,
    }), { ok: true });
  }
  assert.deepEqual(deliveries, []);
});

test('a delivered token resets credentials once and revokes every existing session', async () => {
  const account = registerUser({ name: '重置用户', email: uniqueEmail('reset_success'), password: 'secret1' }, fakeReq());
  const secondSession = loginWithEmail(account.user.email, 'secret1', fakeReq());
  const issuedAt = Date.now();
  let delivered = null;
  try {
    assert.deepEqual(await requestPasswordReset(`  ${account.user.email.toUpperCase()}  `, {
      deliver: async (email, token) => { delivered = { email, token }; },
      nowMs: issuedAt,
      ipAddress: `success-${crypto.randomUUID()}`,
      waitForDelivery: true,
    }), { ok: true });
    assert.equal(delivered.email, account.user.email);
    assert.match(delivered.token, /^[A-Za-z0-9_-]{40,}$/);

    const tokenRow = db.prepare('SELECT * FROM password_reset_tokens WHERE user_id = ?').get(account.user.id);
    assert.ok(tokenRow);
    assert.notEqual(tokenRow.token_hash, delivered.token, 'raw reset token must never be stored');
    assert.equal(tokenRow.token_hash, crypto.createHash('sha256').update(delivered.token).digest('hex'));
    assert.equal(Date.parse(tokenRow.expires_at) - Date.parse(tokenRow.created_at), 60 * 60 * 1000);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?').get(account.user.id).count, 2);

    assert.deepEqual(resetPasswordWithToken(delivered.token, 'new-secret', { nowMs: issuedAt + 1000 }), {
      ok: true,
      userId: account.user.id,
    });
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?').get(account.user.id).count, 0);
    assert.throws(() => loginWithEmail(account.user.email, 'secret1', fakeReq()), (error) => error.status === 401);
    const relogged = loginWithEmail(account.user.email, 'new-secret', fakeReq());
    db.prepare('DELETE FROM sessions WHERE id = ?').run(relogged.sessionId);
    assert.throws(
      () => resetPasswordWithToken(delivered.token, 'another-secret', { nowMs: issuedAt + 2000 }),
      (error) => error.status === 400 && error.code === 'RESET_TOKEN_INVALID',
    );
  } finally {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(secondSession.sessionId);
    cleanupUser(account.user.id);
  }
});

test('invalid, expired and malformed reset attempts preserve the current password', async () => {
  const account = registerUser({ name: '过期令牌', email: uniqueEmail('reset_expired'), password: 'secret1' }, fakeReq());
  const issuedAt = Date.now();
  let token = '';
  try {
    await requestPasswordReset(account.user.email, {
      deliver: async (_email, value) => { token = value; },
      nowMs: issuedAt,
      ipAddress: `expired-${crypto.randomUUID()}`,
      waitForDelivery: true,
    });
    assert.throws(
      () => resetPasswordWithToken(42, 'new-secret', { nowMs: issuedAt + 1000 }),
      (error) => error.status === 400 && error.code === 'RESET_TOKEN_INVALID',
    );
    assert.throws(
      () => resetPasswordWithToken(token, null, { nowMs: issuedAt + 1000 }),
      (error) => error.status === 400 && error.code === 'PASSWORD_INVALID',
    );
    assert.throws(
      () => resetPasswordWithToken(token, 'x'.repeat(129), { nowMs: issuedAt + 1000 }),
      (error) => error.status === 400 && error.code === 'PASSWORD_TOO_LONG',
    );
    assert.throws(
      () => resetPasswordWithToken('not-a-real-token', 'new-secret', { nowMs: issuedAt + 1000 }),
      (error) => error.status === 400 && error.code === 'RESET_TOKEN_INVALID',
    );
    assert.throws(
      () => resetPasswordWithToken(token, 'short', { nowMs: issuedAt + 1000 }),
      (error) => error.status === 400,
    );
    assert.throws(
      () => resetPasswordWithToken(token, 'new-secret', { nowMs: issuedAt + 60 * 60 * 1000 }),
      (error) => error.status === 400 && error.code === 'RESET_TOKEN_INVALID',
    );
    const relogged = loginWithEmail(account.user.email, 'secret1', fakeReq());
    db.prepare('DELETE FROM sessions WHERE id = ?').run(relogged.sessionId);
  } finally {
    cleanupUser(account.user.id);
  }
});

test('reset requests are throttled by normalized email without storing raw identifiers', async () => {
  const account = registerUser({ name: '限流账号', email: uniqueEmail('reset_limit'), password: 'secret1' }, fakeReq());
  const nowMs = Date.now();
  const deliveries = [];
  const ipAddress = `limit-${crypto.randomUUID()}`;
  try {
    for (let index = 0; index < 3; index += 1) {
      await requestPasswordReset(index % 2 ? account.user.email.toUpperCase() : account.user.email, {
        deliver: async (email, token) => deliveries.push({ email, token }),
        nowMs: nowMs + index,
        ipAddress,
        waitForDelivery: true,
      });
    }
    assert.equal(deliveries.length, 3);
    await assert.rejects(
      requestPasswordReset(account.user.email, {
        deliver: async () => {},
        nowMs: nowMs + 3,
        ipAddress,
      }),
      (error) => error.status === 429 && error.code === 'PASSWORD_RESET_THROTTLED',
    );
    const rows = db.prepare('SELECT token_hash FROM password_reset_tokens WHERE user_id = ?').all(account.user.id);
    assert.equal(rows.length, 1, 'only the latest reset token remains valid');
    assert.ok(rows.every((row) => !row.token_hash.includes(account.user.email)));
  } finally {
    cleanupUser(account.user.id);
  }
});

test('a failed mail delivery removes the unusable reset token', async () => {
  const account = registerUser({ name: '投递失败', email: uniqueEmail('reset_delivery_failure'), password: 'secret1' }, fakeReq());
  try {
    assert.deepEqual(await requestPasswordReset(account.user.email, {
      deliver: async () => { throw new Error('provider unavailable'); },
      ipAddress: `delivery-failure-${crypto.randomUUID()}`,
      waitForDelivery: true,
    }), { ok: true });
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM password_reset_tokens WHERE user_id = ?').get(account.user.id).count, 0);
  } finally {
    cleanupUser(account.user.id);
  }
});

test('the IP quota applies across different recipient addresses', async () => {
  const nowMs = Date.now();
  const ipAddress = `shared-ip-${crypto.randomUUID()}`;
  const deliver = async () => { throw new Error('unknown recipients must not be delivered'); };
  for (let index = 0; index < 10; index += 1) {
    assert.deepEqual(await requestPasswordReset(uniqueEmail(`reset_ip_${index}`), {
      deliver,
      nowMs: nowMs + index,
      ipAddress,
    }), { ok: true });
  }
  await assert.rejects(
    requestPasswordReset(uniqueEmail('reset_ip_blocked'), {
      deliver,
      nowMs: nowMs + 10,
      ipAddress,
    }),
    (error) => error.status === 429 && error.code === 'PASSWORD_RESET_THROTTLED',
  );
});

test('changing the password while signed in invalidates outstanding recovery links', async () => {
  const account = registerUser({ name: '主动改密', email: uniqueEmail('reset_changed'), password: 'secret1' }, fakeReq());
  let token = '';
  try {
    await requestPasswordReset(account.user.email, {
      deliver: async (_email, value) => { token = value; },
      ipAddress: `changed-${crypto.randomUUID()}`,
      waitForDelivery: true,
    });
    assert.ok(token);
    assert.deepEqual(changePassword(account.user.id, {
      currentPassword: 'secret1',
      newPassword: 'changed-secret',
    }), { ok: true });
    assert.throws(
      () => resetPasswordWithToken(token, 'reset-secret'),
      (error) => error.status === 400 && error.code === 'RESET_TOKEN_INVALID',
    );
    const relogged = loginWithEmail(account.user.email, 'changed-secret', fakeReq());
    db.prepare('DELETE FROM sessions WHERE id = ?').run(relogged.sessionId);
  } finally {
    cleanupUser(account.user.id);
  }
});

test('reset links keep the one-time token in the fragment and validate the configured base URL', () => {
  const url = new URL(buildPasswordResetUrl('https://maps.example.test/base/', 'token with / symbols'));
  assert.equal(url.origin, 'https://maps.example.test');
  assert.equal(url.pathname, '/reset-password');
  assert.equal(url.search, '');
  assert.equal(url.hash, '#token=token%20with%20%2F%20symbols');
  assert.throws(() => buildPasswordResetUrl('http://maps.example.test', 'token'), /HTTPS/);
  assert.match(buildPasswordResetUrl('http://127.0.0.1:5173', 'token'), /^http:\/\/127\.0\.0\.1:5173\/reset-password#token=/);
});
