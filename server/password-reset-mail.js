import crypto from 'node:crypto';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const DELIVERY_TIMEOUT_MS = 10_000;

function isLoopback(hostname) {
  const host = String(hostname || '').toLowerCase();
  return host === 'localhost' || host === '::1' || host === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(host);
}

function readBaseUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('PASSWORD_RESET_BASE_URL 必须是有效的绝对网址');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('PASSWORD_RESET_BASE_URL 不能包含账号、查询参数或锚点');
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url.hostname))) {
    throw new Error('PASSWORD_RESET_BASE_URL 必须使用 HTTPS，本地 loopback 开发地址除外');
  }
  return url;
}

export function buildPasswordResetUrl(baseUrl, token) {
  const base = readBaseUrl(baseUrl);
  const value = String(token || '').trim();
  if (!base || !value) throw new Error('缺少密码重置链接配置');
  const resetUrl = new URL('/reset-password', base);
  resetUrl.hash = `token=${encodeURIComponent(value)}`;
  return resetUrl.toString();
}

function emailHtml(resetUrl) {
  return `<!doctype html>
<html lang="zh-CN">
  <body style="margin:0;padding:32px;background:#f4f1e9;color:#171714;font-family:Arial,'PingFang SC',sans-serif;line-height:1.7">
    <main style="max-width:560px;margin:0 auto;padding:32px;background:#fffdf7;border:1px solid #ded8ca">
      <p style="margin:0 0 8px;color:#b84b35;font-size:13px;letter-spacing:.08em">地图说 · MAP TALK</p>
      <h1 style="margin:0 0 18px;font-size:26px;font-weight:600">重置你的密码</h1>
      <p>我们收到了密码重置请求。请点击下面的按钮设置新密码，此链接将在一段时间后失效。</p>
      <p style="margin:26px 0"><a href="${resetUrl}" style="display:inline-block;padding:11px 18px;background:#171714;color:#fff;text-decoration:none">设置新密码</a></p>
      <p style="color:#69665f;font-size:13px">如果不是你发起的请求，可以忽略这封邮件。你的密码不会被更改。</p>
      <hr style="margin:28px 0;border:0;border-top:1px solid #ded8ca">
      <h2 style="margin:0 0 10px;font-size:18px">Reset your password</h2>
      <p style="color:#69665f;font-size:13px">Use the button above to choose a new password. If you did not request this, you can safely ignore this email.</p>
    </main>
  </body>
</html>`;
}

function emailText(resetUrl) {
  return `地图说 · Map Talk\n\n重置你的密码：\n${resetUrl}\n\n如果不是你发起的请求，可以忽略这封邮件。你的密码不会被更改。\n\nReset your password:\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`;
}

export function getPasswordResetDelivery() {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.PASSWORD_RESET_FROM || '').trim();
  const baseUrlValue = String(process.env.PASSWORD_RESET_BASE_URL || '').trim();
  if (!apiKey || !from || !baseUrlValue) return null;
  let baseUrl;
  try {
    baseUrl = readBaseUrl(baseUrlValue);
  } catch {
    return null;
  }

  return async function deliverPasswordReset(email, token) {
    const recipient = String(email || '').trim().toLowerCase();
    const tokenValue = String(token || '').trim();
    if (!recipient || !tokenValue) throw new Error('缺少密码重置邮件参数');
    const resetUrl = buildPasswordResetUrl(baseUrl, tokenValue);
    const idempotencyKey = crypto.createHash('sha256').update(tokenValue).digest('hex');
    let response;
    try {
      response = await fetch(RESEND_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `password-reset/${idempotencyKey}`,
        },
        body: JSON.stringify({
          from,
          to: [recipient],
          subject: '重置地图说密码 · Reset your Map Talk password',
          html: emailHtml(resetUrl),
          text: emailText(resetUrl),
        }),
        signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
      });
    } catch {
      throw new Error('密码重置邮件发送失败');
    }
    if (!response.ok) throw new Error('密码重置邮件发送失败');
  };
}
