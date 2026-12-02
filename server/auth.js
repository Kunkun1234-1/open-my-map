import crypto from 'node:crypto';
import {
  audit, createRegisteredUser, createSession, db, deleteSession, deleteSessionsByUser,
  getSessionRow, getUserById, getUserByEmail, hashPassword, listSessionsByUser, now,
  publicUser, touchSession, verifyPassword,
} from './db.js';

const SESSION_TTL_DAYS = Number(process.env.SESSION_TTL_DAYS || 30);
const MIN_PASSWORD_LENGTH = 6;
const MAX_RESET_PASSWORD_LENGTH = 128;
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;
const RESET_RATE_WINDOW_MS = 15 * 60 * 1000;
const RESET_EMAIL_LIMIT = 3;
const RESET_IP_LIMIT = 10;
const resetEmailAttempts = new Map();
const resetIpAttempts = new Map();

function readToken(req) {
  const header = req.get('authorization') || req.get('Authorization') || '';
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  return '';
}

function clientInfo(req) {
  const forwarded = req.get('x-forwarded-for') || '';
  return {
    ip: String(forwarded.split(',')[0] || req.socket?.remoteAddress || '').trim(),
    userAgent: String(req.get('user-agent') || '').slice(0, 240),
  };
}

const touchUserSeen = db.prepare('UPDATE users SET last_seen = ? WHERE id = ?');

// 中间件：加载当前会话与用户，注入 req.session / req.user。不强制登录。
export function loadSession(req, res, next) {
  const token = readToken(req);
  const sessionRow = getSessionRow(token);
  req.sessionId = sessionRow?.id || null;
  req.session = sessionRow || null;
  if (sessionRow) {
    const user = getUserById(sessionRow.user_id);
    req.user = user && user.status !== 'disabled' ? publicUser(user) : null;
    if (req.user) {
      touchSession(sessionRow.id);
      touchUserSeen.run(now(), user.id);
    }
  } else {
    req.user = null;
  }
  next();
}

export function requireUser(req, res, next) {
  if (req.user) return next();
  res.status(401).json({ error: '请先登录' });
}

export function requireDataAdmin(req, res, next) {
  if (req.user?.role === 'admin') return next();
  res.status(403).json({ error: '需要数据管理员权限' });
}

function requireProjectRoleForMap(minRoles) {
  return async (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: '请先登录' });
    if (req.user.role === 'admin') return next();
    const mapId = id(req.params.mapId);
    const membership = db.prepare(`
      SELECT pm.role FROM project_members pm
      JOIN maps m ON m.project_id = pm.project_id
      WHERE m.id = ? AND pm.user_id = ?
    `).get(mapId, req.user.id);
    if (membership && minRoles.includes(membership.role)) return next();
    res.status(403).json({ error: '无权修改该地图' });
  };
}

const requireEditorForMap = requireProjectRoleForMap(['owner', 'editor']);
const requireOwnerForMap = requireProjectRoleForMap(['owner']);

export { requireEditorForMap, requireOwnerForMap };

export function roleForMap(user, mapId) {
  if (!user) return null;
  if (user.role === 'admin') return 'admin';
  const row = db.prepare(`
    SELECT pm.role FROM project_members pm
    JOIN maps m ON m.project_id = pm.project_id
    WHERE m.id = ? AND pm.user_id = ?
  `).get(mapId, user.id);
  return row?.role || null;
}

function issueSession(user, req) {
  const sessionId = crypto.randomBytes(32).toString('base64url');
  createSession(sessionId, user.id, { ...clientInfo(req), ttlDays: SESSION_TTL_DAYS });
  audit('login', 'user', user.id, `用户登录（会话 ${sessionId.slice(0, 8)}）`);
  return { user: publicUser(user), sessionId };
}

function assertPassword(password) {
  const value = String(password || '');
  if (value.length < MIN_PASSWORD_LENGTH) {
    const err = new Error(`密码至少 ${MIN_PASSWORD_LENGTH} 位`);
    err.status = 400;
    throw err;
  }
  return value;
}

function assertResetPassword(password) {
  if (typeof password !== 'string') {
    const err = new Error('请输入新密码');
    err.status = 400;
    err.code = 'PASSWORD_INVALID';
    throw err;
  }
  const value = assertPassword(password);
  if (value.length > MAX_RESET_PASSWORD_LENGTH) {
    const err = new Error(`密码不能超过 ${MAX_RESET_PASSWORD_LENGTH} 位`);
    err.status = 400;
    err.code = 'PASSWORD_TOO_LONG';
    throw err;
  }
  return value;
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function rateLimitError() {
  const err = new Error('请求过于频繁，请稍后再试');
  err.status = 429;
  err.code = 'PASSWORD_RESET_THROTTLED';
  return err;
}

function takeRateLimit(bucket, key, limit, nowMs) {
  if (!key) return;
  const start = nowMs - RESET_RATE_WINDOW_MS;
  if (!bucket.has(key) && bucket.size >= 10000) {
    for (const [entryKey, stamps] of bucket) {
      if (!stamps.some((stamp) => stamp > start)) bucket.delete(entryKey);
    }
    if (bucket.size >= 10000) throw rateLimitError();
  }
  const recent = (bucket.get(key) || []).filter((stamp) => stamp > start);
  if (recent.length >= limit) throw rateLimitError();
  recent.push(nowMs);
  bucket.set(key, recent);
}

export async function requestPasswordReset(email, {
  deliver,
  nowMs = Date.now(),
  ipAddress = '',
  waitForDelivery = false,
} = {}) {
  if (typeof deliver !== 'function') {
    const err = new Error('密码找回服务尚未配置');
    err.status = 503;
    err.code = 'PASSWORD_RESET_UNAVAILABLE';
    throw err;
  }
  const rawEmail = typeof email === 'string' ? email.trim() : '';
  const emailRateIdentity = rawEmail.slice(0, 254).toLowerCase();
  const normalizedEmail = rawEmail.length <= 254
    && /^[^\s<>,@]+@[^\s<>,@]+\.[^\s<>,@]+$/.test(rawEmail)
    ? rawEmail.toLowerCase()
    : '';
  const emailKey = tokenHash(emailRateIdentity);
  takeRateLimit(resetIpAttempts, tokenHash(String(ipAddress || 'unknown')), RESET_IP_LIMIT, nowMs);
  takeRateLimit(resetEmailAttempts, emailKey, RESET_EMAIL_LIMIT, nowMs);

  if (!normalizedEmail) return { ok: true };
  const user = getUserByEmail(normalizedEmail);
  if (!user || user.status === 'disabled') {
    // Keep the HTTP response and computational shape independent of account existence.
    tokenHash(crypto.randomBytes(32).toString('base64url'));
    return { ok: true };
  }

  const token = crypto.randomBytes(32).toString('base64url');
  const hash = tokenHash(token);
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + RESET_TOKEN_TTL_MS).toISOString();
  db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ? OR expires_at <= ?')
    .run(user.id, createdAt);
  db.prepare(`
    INSERT INTO password_reset_tokens (token_hash, user_id, created_at, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(hash, user.id, createdAt, expiresAt);
  const delivery = Promise.resolve()
    .then(() => deliver(user.email, token))
    .then(() => audit('password-reset-request', 'user', user.id, '发送密码重置邮件'))
    .catch(() => {
      db.prepare('DELETE FROM password_reset_tokens WHERE token_hash = ?').run(hash);
      audit('password-reset-delivery-failed', 'user', user.id, '密码重置邮件发送失败');
    });
  if (waitForDelivery) await delivery;
  return { ok: true };
}

export function resetPasswordWithToken(token, password, { nowMs = Date.now() } = {}) {
  if (typeof token !== 'string' || !token) {
    const err = new Error('重置链接无效或已过期');
    err.status = 400;
    err.code = 'RESET_TOKEN_INVALID';
    throw err;
  }
  const rawToken = token;
  // Always validate the password before opening the write transaction.
  const nextPassword = assertResetPassword(password);
  const changedAt = new Date(nowMs).toISOString();
  let userId;
  db.exec('BEGIN IMMEDIATE');
  try {
    const row = rawToken ? db.prepare(`
      SELECT prt.user_id
      FROM password_reset_tokens prt
      JOIN users u ON u.id = prt.user_id
      WHERE prt.token_hash = ?
        AND prt.used_at IS NULL
        AND prt.expires_at > ?
        AND u.status = 'active'
    `).get(tokenHash(rawToken), changedAt) : null;
    if (!row) {
      const err = new Error('重置链接无效或已过期');
      err.status = 400;
      err.code = 'RESET_TOKEN_INVALID';
      throw err;
    }
    userId = row.user_id;
    const consumed = db.prepare(`
      UPDATE password_reset_tokens
      SET used_at = ?
      WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?
    `).run(changedAt, tokenHash(rawToken), changedAt);
    if (Number(consumed.changes) !== 1) {
      const err = new Error('重置链接无效或已过期');
      err.status = 400;
      err.code = 'RESET_TOKEN_INVALID';
      throw err;
    }
    db.prepare('UPDATE users SET password_hash = ?, last_seen = ? WHERE id = ?')
      .run(hashPassword(nextPassword), changedAt, userId);
    db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL')
      .run(changedAt, userId);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    audit('password-reset', 'user', userId, '通过邮件重置登录密码并撤销全部会话');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { ok: true, userId };
}

// 普通用户注册：固定为 editor，不可自助成为数据管理员。
export function registerUser({ name, email, password }, req) {
  const displayName = String(name || '').trim();
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!displayName) {
    const err = new Error('请输入昵称');
    err.status = 400;
    throw err;
  }
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    const err = new Error('请输入有效邮箱');
    err.status = 400;
    throw err;
  }
  const passwordValue = assertPassword(password);
  if (getUserByEmail(normalizedEmail)) {
    const err = new Error('该邮箱已注册');
    err.status = 409;
    throw err;
  }
  const user = createRegisteredUser({
    name: displayName,
    email: normalizedEmail,
    passwordHash: hashPassword(passwordValue),
  });
  return issueSession(user, req);
}

export function loginWithEmail(email, password, req) {
  const normalized = String(email || '').trim();
  if (!normalized) {
    const err = new Error('请输入邮箱');
    err.status = 400;
    throw err;
  }
  const user = getUserByEmail(normalized);
  if (!user) {
    const err = new Error('邮箱或密码不正确');
    err.status = 401;
    throw err;
  }
  if (user.status === 'disabled') {
    const err = new Error('该账号已停用');
    err.status = 403;
    throw err;
  }
  if (!user.password_hash) {
    const err = new Error('该账号尚未设置密码，请联系数据管理员');
    err.status = 403;
    throw err;
  }
  if (!verifyPassword(password, user.password_hash)) {
    const err = new Error('邮箱或密码不正确');
    err.status = 401;
    throw err;
  }
  return issueSession(user, req);
}

export function updateProfile(userId, input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    const err = new Error('个人资料格式不正确');
    err.status = 400;
    throw err;
  }
  const user = getUserById(userId);
  if (!user) {
    const err = new Error('用户不存在');
    err.status = 404;
    throw err;
  }
  const has = (key) => Object.prototype.hasOwnProperty.call(input, key);
  const readText = (key, label, maxLength, { required = false } = {}) => {
    if (!has(key)) return null;
    if (typeof input[key] !== 'string') {
      const err = new Error(`${label}必须是文本`);
      err.status = 400;
      throw err;
    }
    const value = input[key].trim();
    if (required && !value) {
      const err = new Error(`请输入${label}`);
      err.status = 400;
      throw err;
    }
    if (value.length > maxLength) {
      const err = new Error(`${label}不能超过 ${maxLength} 个字符`);
      err.status = 400;
      throw err;
    }
    return value;
  };

  // Parse every supplied field before writing so a later validation failure cannot partially update the profile.
  const displayName = readText('name', '昵称', 60, { required: true });
  const organization = readText('organization', '机构', 120);
  const researchInterests = readText('researchInterests', '研究兴趣', 500);
  const nextName = displayName ?? user.name;
  const nextDisplayName = displayName ?? user.display_name;
  const nextOrganization = organization ?? user.organization ?? '';
  const nextResearchInterests = researchInterests ?? user.research_interests ?? '';

  db.prepare(`
    UPDATE users
    SET name = ?, display_name = ?, organization = ?, research_interests = ?, last_seen = ?
    WHERE id = ?
  `).run(nextName, nextDisplayName, nextOrganization, nextResearchInterests, now(), userId);
  const changed = [
    displayName !== null ? '昵称' : null,
    organization !== null ? '机构' : null,
    researchInterests !== null ? '研究兴趣' : null,
  ].filter(Boolean).join('、');
  audit('update', 'user', userId, `更新个人资料${changed ? `：${changed}` : ''}`);
  return publicUser(getUserById(userId));
}

export function changePassword(userId, { currentPassword, newPassword }) {
  const user = getUserById(userId);
  if (!user) {
    const err = new Error('用户不存在');
    err.status = 404;
    throw err;
  }
  if (user.password_hash && !verifyPassword(currentPassword, user.password_hash)) {
    const err = new Error('当前密码不正确');
    err.status = 401;
    throw err;
  }
  if (!user.password_hash && String(currentPassword || '')) {
    const err = new Error('当前密码不正确');
    err.status = 401;
    throw err;
  }
  const next = assertPassword(newPassword);
  if (user.password_hash && verifyPassword(next, user.password_hash)) {
    const err = new Error('新密码不能与当前密码相同');
    err.status = 400;
    throw err;
  }
  db.prepare('UPDATE users SET password_hash = ?, last_seen = ? WHERE id = ?')
    .run(hashPassword(next), now(), userId);
  db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL')
    .run(now(), userId);
  audit('update', 'user', userId, '修改登录密码');
  return { ok: true };
}

export function logoutSession(sessionId) {
  deleteSession(sessionId);
}

export function revokeAllSessions(userId) {
  deleteSessionsByUser(userId);
  audit('logout', 'user', userId, '强制下线全部会话');
}

export function mySessions(userId) {
  return listSessionsByUser(userId);
}

function id(value) {
  return Number.parseInt(value, 10);
}
