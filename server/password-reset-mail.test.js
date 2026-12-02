import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPasswordResetUrl, getPasswordResetDelivery } from './password-reset-mail.js';

const configNames = ['PASSWORD_RESET_BASE_URL', 'PASSWORD_RESET_FROM', 'RESEND_API_KEY'];

function withConfig(values, callback) {
  const original = Object.fromEntries(configNames.map(name => [name, process.env[name]]));
  for (const name of configNames) {
    if (values[name] === undefined) delete process.env[name];
    else process.env[name] = values[name];
  }
  return Promise.resolve(callback()).finally(() => {
    for (const name of configNames) {
      if (original[name] === undefined) delete process.env[name];
      else process.env[name] = original[name];
    }
  });
}

test('password reset delivery stays disabled until every setting is present', async () => {
  await withConfig({
    PASSWORD_RESET_BASE_URL: '',
    PASSWORD_RESET_FROM: 'Map Talk <account@example.com>',
    RESEND_API_KEY: 're_test',
  }, () => assert.equal(getPasswordResetDelivery(), null));
  await withConfig({
    PASSWORD_RESET_BASE_URL: 'http://maps.example.com',
    PASSWORD_RESET_FROM: 'Map Talk <account@example.com>',
    RESEND_API_KEY: 're_test',
  }, () => assert.equal(getPasswordResetDelivery(), null));
});

test('password reset links keep the token in a fragment and enforce secure origins', () => {
  assert.equal(
    buildPasswordResetUrl('https://maps.example.com/', 'a+b/c'),
    'https://maps.example.com/reset-password#token=a%2Bb%2Fc',
  );
  assert.equal(
    buildPasswordResetUrl('http://127.0.0.1:5173', 'local-token'),
    'http://127.0.0.1:5173/reset-password#token=local-token',
  );
  assert.equal(
    buildPasswordResetUrl('http://[::1]:5173', 'local-token'),
    'http://[::1]:5173/reset-password#token=local-token',
  );
  assert.throws(() => buildPasswordResetUrl('http://maps.example.com', 'token'), /HTTPS/);
});

test('password reset delivery posts a bilingual email through Resend', async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return { ok: true };
  };
  try {
    await withConfig({
      PASSWORD_RESET_BASE_URL: 'https://maps.example.com',
      PASSWORD_RESET_FROM: 'Map Talk <account@maps.example.com>',
      RESEND_API_KEY: 're_test',
    }, async () => {
      const deliver = getPasswordResetDelivery();
      assert.equal(typeof deliver, 'function');
      await deliver('USER@example.com', 'secret-token');
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(request.url, 'https://api.resend.com/emails');
  assert.equal(request.options.headers.Authorization, 'Bearer re_test');
  assert.match(request.options.headers['Idempotency-Key'], /^password-reset\/[a-f0-9]{64}$/);
  const body = JSON.parse(request.options.body);
  assert.deepEqual(body.to, ['user@example.com']);
  assert.match(body.html, /https:\/\/maps\.example\.com\/reset-password#token=secret-token/);
  assert.match(body.text, /Reset your password/);
});

test('password reset delivery does not expose provider details on failure', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 422 });
  try {
    await withConfig({
      PASSWORD_RESET_BASE_URL: 'https://maps.example.com',
      PASSWORD_RESET_FROM: 'Map Talk <account@maps.example.com>',
      RESEND_API_KEY: 're_test',
    }, async () => {
      await assert.rejects(
        getPasswordResetDelivery()('user@example.com', 'secret-token'),
        error => error.message === '密码重置邮件发送失败',
      );
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
