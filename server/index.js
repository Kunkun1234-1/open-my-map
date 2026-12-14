import { validImportGeometry } from '../shared/import-geometry.js';
import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import path from 'node:path';
import http from 'node:http';
import { existsSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { fileTypeFromFile } from 'file-type';
import {
  db, getMap, getMapPreview, getPublicMap, listMaps, listProjects, adminStats, backupData, audit, now,
  listVisibleMaps, listVisibleProjects, projectListItem, createProjectOwnedBy, inviteProjectMember,
  listProjectMembers, updateProjectMemberRole, removeProjectMember, transferProjectOwnership,
  updateProjectMetadata, updateProjectMetadataAndCover, deleteEmptyProject,
  hashPassword, normalizeGlobalRole, canManageMap, listVisibleTrashMaps, getTrashedMapForUser, setMapFavorite,
  canAccessProject, canEditProject, canEditMap, canViewMap,
  reorderMapLayers, reorderLayerFeatures, moveMapFeature, updateMapLayerStyle,
  updateMapStoryOrder,
  createContentCheckpoint, restoreContentCheckpoint,
  saveMapDirections, validateDirectionsPayload,
  updateUserAvatar,
  updateUserHomeSlideBackground,
  updateUserHomeSlides,
  updateUserHomeHeroTitles,
  getUserHomeSlides,
  resolveUserHomeSlide,
  isHomeBackgroundStoredNameInUse,
  validateCustomColumns, validateFeatureProperties, reconcileFeatureCustomData,
} from './db.js';
import {
  loadSession, loginWithEmail, logoutSession, registerUser, updateProfile, changePassword,
  mySessions, requireUser, revokeAllSessions, requestPasswordReset, resetPasswordWithToken,
} from './auth.js';
import { attachRealtime, broadcastMapOp, createMapOp, disconnectRealtimeUser } from './realtime.js';
import { createPublicPreviewAMapProxy, loadPublicPreviewAMapCredentials } from './preview-amap.js';
import { getPasswordResetDelivery } from './password-reset-mail.js';
import { BASE_MAP_FEATURES, BASE_MAP_KEYS, normalizeBaseMapFeatures } from '../shared/base-map.js';
import { detailImageOptions, detailTextOptions, readFeatureDetailCanvasPosition } from '../shared/feature-details.js';

const app = express();
const publicPreview = process.env.OPEN_MY_MAP_PUBLIC_PREVIEW === '1';
const adminEnabled = !publicPreview || process.env.OPEN_MY_MAP_ENABLE_ADMIN === '1';
const host = publicPreview ? '127.0.0.1' : '0.0.0.0';
const port = Number(process.env.PORT || 4173);
const ADMIN_KEY = process.env.OPEN_MY_MAP_ADMIN_KEY || 'omm-admin-2026';
const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, publicPreview ? '../data/public-preview/site' : '../dist');
const uploadsDir = process.env.UPLOAD_DIR || path.resolve(here, '../data/uploads');
const uploadTempDir = process.env.UPLOAD_TEMP_DIR || path.resolve(here, '../data/.upload-tmp');
const coversDir = process.env.COVER_DIR || path.resolve(uploadsDir, '../covers');
const avatarsDir = process.env.AVATAR_DIR || path.resolve(here, '../data/avatars');
const homeBackgroundsDir = process.env.HOME_BACKGROUND_DIR || path.resolve(here, '../data/home-backgrounds');
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const MAX_ATTACHMENTS_PER_FEATURE = 12;
const MAX_FILES_PER_UPLOAD = 8;
const MAX_COVER_BYTES = 10 * 1024 * 1024;
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const MAX_HOME_BACKGROUND_BYTES = 10 * 1024 * 1024;
const MAX_MAP_NAME_LENGTH = 120;
const MAX_MAP_DESCRIPTION_LENGTH = 2000;
const MAX_DETAIL_BLOCKS = 60;
const MAX_DETAIL_TEXT_LENGTH = 20_000;
const MAX_DETAIL_CAPTION_LENGTH = 500;
const MAX_DETAIL_TEXT_RUNS = 1000;
const detailBlockIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const supportedMediaTypes = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
  'video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v',
]);
const supportedCoverTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['image/avif', 'avif'],
]);
const invalidFileNameCharacters = new Set('<>:"/\\|?*');

mkdirSync(uploadsDir, { recursive: true });
mkdirSync(uploadTempDir, { recursive: true });
mkdirSync(coversDir, { recursive: true });
mkdirSync(avatarsDir, { recursive: true });
mkdirSync(homeBackgroundsDir, { recursive: true });

app.disable('x-powered-by');
if (publicPreview) {
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  if (!adminEnabled) app.use(['/admin', '/api/admin'], (_req, res) => res.sendStatus(404));
  const credentials = loadPublicPreviewAMapCredentials();
  if (credentials.key && credentials.securityJsCode) {
    app.use('/_AMapService', createPublicPreviewAMapProxy(credentials));
  }
} else {
  app.use(cors());
}
app.use(express.json({ limit: '12mb' }));
// 所有请求注入当前会话/用户。
app.use(loadSession);
app.use('/uploads', (req, res, next) => {
  let storedName;
  // 与静态文件服务一致地处理编码字符和重复斜杠，避免路径别名绕过回收站校验。
  try { storedName = path.posix.normalize(decodeURIComponent(req.path)).slice(1); } catch { return res.status(400).json({ error: '无效媒体路径' }); }
  const deletedAttachment = db.prepare(`
    SELECT 1 FROM attachments a
    JOIN features f ON f.id = a.feature_id
    JOIN layers l ON l.id = f.layer_id
    JOIN maps m ON m.id = l.map_id
    WHERE a.stored_name = ? AND m.deleted_at IS NOT NULL
  `).get(storedName);
  if (deletedAttachment) return res.status(404).json({ error: '媒体文件不存在' });
  next();
});
app.use('/uploads', express.static(uploadsDir, {
  dotfiles: 'deny',
  index: false,
  maxAge: '1d',
  setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
}));
app.use('/uploads', (req, res) => res.status(404).json({ error: '媒体文件不存在' }));

const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const id = (value) => Number.parseInt(value, 10);
const notFound = (res, message = '未找到对应数据') => res.status(404).json({ error: message });

const mediaUpload = multer({
  dest: uploadTempDir,
  limits: { files: MAX_FILES_PER_UPLOAD, fileSize: MAX_VIDEO_BYTES },
  fileFilter: (req, file, done) => {
    const mime = String(file.mimetype || '').toLowerCase();
    if (mime.startsWith('image/') || mime.startsWith('video/') || mime === 'application/octet-stream') return done(null, true);
    const error = new Error('仅支持图片或视频文件');
    error.status = 415;
    return done(error);
  },
});

const coverUpload = multer({
  dest: uploadTempDir,
  limits: { files: 1, fileSize: MAX_COVER_BYTES },
});

const avatarUpload = multer({
  dest: uploadTempDir,
  limits: { files: 1, fileSize: MAX_AVATAR_BYTES },
});

const homeBackgroundUpload = multer({
  dest: uploadTempDir,
  limits: { files: 1, fileSize: MAX_HOME_BACKGROUND_BYTES },
});

function singleCoverUpload(req, res, next) {
  coverUpload.single('file')(req, res, (error) => {
    if (!error) return next();
    cleanupTemporaryFiles([...(Array.isArray(req.files) ? req.files : []), req.file].filter(Boolean));
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: `封面图片不能超过 ${Math.round(MAX_COVER_BYTES / 1024 / 1024)} MB` });
    }
    if (error instanceof multer.MulterError && error.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ error: '请使用单个 file 字段上传封面图片' });
    }
    return next(error);
  });
}

function singleAvatarUpload(req, res, next) {
  avatarUpload.single('file')(req, res, (error) => {
    if (!error) return next();
    cleanupTemporaryFiles([...(Array.isArray(req.files) ? req.files : []), req.file].filter(Boolean));
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: `头像图片不能超过 ${Math.round(MAX_AVATAR_BYTES / 1024 / 1024)} MB` });
    }
    if (error instanceof multer.MulterError && ['LIMIT_UNEXPECTED_FILE', 'LIMIT_FILE_COUNT'].includes(error.code)) {
      return res.status(400).json({ error: '请使用单个 file 字段上传头像图片' });
    }
    return next(error);
  });
}

function singleHomeBackgroundUpload(req, res, next) {
  homeBackgroundUpload.single('file')(req, res, (error) => {
    if (!error) return next();
    cleanupTemporaryFiles([...(Array.isArray(req.files) ? req.files : []), req.file].filter(Boolean));
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: `主页背景图片不能超过 ${Math.round(MAX_HOME_BACKGROUND_BYTES / 1024 / 1024)} MB` });
    }
    if (error instanceof multer.MulterError && ['LIMIT_UNEXPECTED_FILE', 'LIMIT_FILE_COUNT'].includes(error.code)) {
      return res.status(400).json({ error: '请使用单个 file 字段上传主页背景图片' });
    }
    return next(error);
  });
}

function httpError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function validateDetailFormat(item, options) {
  const format = {};
  for (const [field, values] of Object.entries(options)) {
    if (!Object.hasOwn(item, field)) continue;
    if (!values.includes(item[field])) throw httpError(`图文格式 ${field} 无效`);
    format[field] = item[field];
  }
  return format;
}

function validateDetailBlocks(value, featureId = null) {
  if (value === null) return null;
  if (!Array.isArray(value)) throw httpError('图文详情必须是数组或 null');
  if (value.length > MAX_DETAIL_BLOCKS) throw httpError(`图文详情不能超过 ${MAX_DETAIL_BLOCKS} 个内容块`);
  const imageAttachments = new Set(featureId ? db.prepare(
    "SELECT id FROM attachments WHERE feature_id = ? AND kind = 'image'",
  ).all(featureId).map((row) => row.id) : []);
  const ids = new Set();
  return value.map((block) => {
    if (!block || typeof block !== 'object' || Array.isArray(block)) throw httpError('图文详情内容块格式无效');
    const blockId = typeof block.id === 'string' ? block.id : '';
    if (!detailBlockIdPattern.test(blockId)) throw httpError('图文详情内容块 id 格式无效');
    if (ids.has(blockId)) throw httpError('图文详情内容块 id 不能重复');
    ids.add(blockId);
    if (block.type === 'divider') {
      if (!['solid', 'dashed'].includes(block.line)) throw httpError('分割线样式无效');
      const canvas = readFeatureDetailCanvasPosition(block.canvas);
      if (Object.hasOwn(block, 'canvas') && !canvas) throw httpError('分割线位置无效');
      return { id: blockId, type: 'divider', line: block.line, ...(canvas ? { canvas } : {}) };
    }
    if (block.type === 'text') {
      if (typeof block.text !== 'string') throw httpError('文字内容块必须包含 text');
      if (block.text.length > MAX_DETAIL_TEXT_LENGTH) throw httpError(`单个文字内容块不能超过 ${MAX_DETAIL_TEXT_LENGTH} 个字符`);
      const canvas = readFeatureDetailCanvasPosition(block.canvas);
      if (Object.hasOwn(block, 'canvas') && !canvas) throw httpError('文字内容块画布位置无效');
      const result = { id: blockId, type: 'text', text: block.text, ...validateDetailFormat(block, detailTextOptions), ...(canvas ? { canvas } : {}) };
      for (const field of ['color', 'background']) {
        if (!Object.hasOwn(block, field)) continue;
        if (typeof block[field] !== 'string' || !/^#[0-9a-f]{6}$/i.test(block[field])) throw httpError('文字或背景颜色无效');
        result[field] = block[field];
      }
      if (Object.hasOwn(block, 'runs')) {
        if (!Array.isArray(block.runs) || block.runs.length > MAX_DETAIL_TEXT_RUNS) {
          throw httpError(`文字内容块格式不能超过 ${MAX_DETAIL_TEXT_RUNS} 段`);
        }
        const runs = block.runs.map((run) => {
          if (!run || typeof run !== 'object' || Array.isArray(run) || typeof run.text !== 'string') {
            throw httpError('文字格式段必须包含 text');
          }
          for (const key of ['bold', 'italic', 'underline']) {
            if (Object.hasOwn(run, key) && typeof run[key] !== 'boolean') throw httpError('文字格式标记必须是布尔值');
          }
          return {
            text: run.text,
            ...(run.bold === true ? { bold: true } : {}),
            ...(run.italic === true ? { italic: true } : {}),
            ...(run.underline === true ? { underline: true } : {}),
          };
        });
        if (runs.map((run) => run.text).join('') !== block.text) throw httpError('文字格式段必须与正文内容一致');
        result.runs = runs;
      }
      return result;
    }
    if (block.type !== 'images' || !Array.isArray(block.images) || block.images.length < 1 || block.images.length > 2) {
      throw httpError('图片内容块必须包含 1 到 2 张图片');
    }
    return {
      id: blockId,
      type: 'images',
      images: block.images.map((image) => {
        if (!image || typeof image !== 'object' || Array.isArray(image)) throw httpError('图片内容格式无效');
        if (!Number.isSafeInteger(image.attachmentId) || image.attachmentId <= 0 || !imageAttachments.has(image.attachmentId)) {
          throw httpError('图文详情只能使用当前要素已上传的图片');
        }
        if (typeof image.caption !== 'string') throw httpError('图片图注必须是字符串');
        if (image.caption.length > MAX_DETAIL_CAPTION_LENGTH) throw httpError(`图片图注不能超过 ${MAX_DETAIL_CAPTION_LENGTH} 个字符`);
        if (Object.hasOwn(image, 'width') && (!Number.isInteger(image.width) || image.width < 25 || image.width > 100)) {
          throw httpError('图片宽度必须是 25 到 100 的整数');
        }
        const canvas = readFeatureDetailCanvasPosition(image.canvas);
        if (Object.hasOwn(image, 'canvas') && !canvas) throw httpError('图片画布位置无效');
        return {
          attachmentId: image.attachmentId,
          caption: image.caption,
          ...validateDetailFormat(image, detailImageOptions),
          ...(Object.hasOwn(image, 'width') ? { width: image.width } : {}),
          ...(canvas ? { canvas } : {}),
        };
      }),
    };
  });
}

function detailDescription(blocks) {
  return Array.isArray(blocks) ? blocks.find((block) => block.type === 'text')?.text || '' : null;
}

function validateFeatureDescription(value) {
  if (typeof value !== 'string') throw httpError('说明必须是字符串');
  return value;
}

function updateDetailDescription(rawValue, description) {
  if (rawValue == null) return null;
  const blocks = JSON.parse(rawValue);
  if (!Array.isArray(blocks)) return null;
  if (description.length > MAX_DETAIL_TEXT_LENGTH) throw httpError(`说明不能超过 ${MAX_DETAIL_TEXT_LENGTH} 个字符`);
  const textIndex = blocks.findIndex((block) => block?.type === 'text');
  if (textIndex < 0) {
    if (!description) return blocks;
    if (blocks.length >= MAX_DETAIL_BLOCKS) throw httpError(`图文详情不能超过 ${MAX_DETAIL_BLOCKS} 个内容块`);
    return [{ id: 'legacy-description-' + crypto.randomUUID(), type: 'text', text: description }, ...blocks];
  }
  if (blocks[textIndex].text === description) return blocks;
  return blocks.map((block, index) => {
    if (index !== textIndex) return block;
    const { runs: _runs, ...plainBlock } = block;
    return { ...plainBlock, text: description };
  });
}

function removeAttachmentFromDetailBlocks(rawValue, attachmentId) {
  if (rawValue == null) return null;
  const blocks = JSON.parse(rawValue);
  if (!Array.isArray(blocks)) return null;
  return blocks.flatMap((block) => {
    if (block?.type !== 'images' || !Array.isArray(block.images)) return [block];
    const images = block.images.filter((image) => image?.attachmentId !== attachmentId);
    return images.length ? [{ ...block, images }] : [];
  });
}

function readExpectedVersion(req) {
  if (Object.hasOwn(req.body || {}, 'expectedVersion')) {
    const value = Number(req.body.expectedVersion);
    return Number.isFinite(value) ? value : null;
  }
  const header = req.get('if-match');
  if (header == null || header === '') return null;
  const value = Number(header);
  return Number.isFinite(value) ? value : null;
}

function readProjectExpectedVersion(body) {
  if (!Object.hasOwn(body || {}, 'expectedVersion')) return undefined;
  const raw = body.expectedVersion;
  const validNumber = typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 1;
  const validString = typeof raw === 'string' && /^[1-9]\d*$/.test(raw.trim()) && Number.isSafeInteger(Number(raw));
  if (!validNumber && !validString) {
    throw httpError('expectedVersion 必须为正整数');
  }
  return Number(raw);
}

function sendProjectMutationError(res, error) {
  return res.status(error.status || 400).json({
    error: error.message,
    ...(error.conflict ? { conflict: true } : {}),
    ...(error.latest ? { latest: error.latest } : {}),
    ...(error.currentVersion !== undefined ? { currentVersion: error.currentVersion } : {}),
  });
}

function assertVersionMatch(req, res, currentVersion, latestPayload) {
  const expected = readExpectedVersion(req);
  if (expected == null) return true;
  if (Number(currentVersion) === expected) return true;
  res.status(409).json({
    error: '内容已被他人更新，请基于最新版本继续编辑',
    conflict: true,
    expectedVersion: expected,
    currentVersion: Number(currentVersion),
    latest: latestPayload,
  });
  return false;
}

function assertFingerprintMatch(req, res, map) {
  const expected = req.body?.expectedFingerprint;
  if (expected === undefined) return true;
  if (typeof expected !== 'string' || !/^[a-f0-9]{64}$/.test(expected)) {
    res.status(400).json({ error: '无效地图内容指纹' });
    return false;
  }
  if (expected === map.contentFingerprint) return true;
  res.status(409).json({ error: '地图已被更新，请基于最新内容继续编辑', conflict: true, latest: map, currentFingerprint: map.contentFingerprint });
  return false;
}

function assertStoryOrderGuards(req, res) {
  const body = req.body || {};
  if (!Object.hasOwn(body, 'expectedVersion') || !Object.hasOwn(body, 'expectedFingerprint')) {
    res.status(428).json({ error: '保存故事顺序需要地图版本和内容指纹' });
    return false;
  }
  if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion <= 0) {
    res.status(400).json({ error: '无效地图版本' });
    return false;
  }
  if (typeof body.expectedFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(body.expectedFingerprint)) {
    res.status(400).json({ error: '无效地图内容指纹' });
    return false;
  }
  return true;
}

// Fingerprint guarding is opt-in for ordinary editing and mandatory for history
// restore. It also prevents other collaborators' edits entering a local history
// entry between capturing its checkpoint and executing its mutation.
app.use((req, res, next) => {
  if (!['POST', 'PATCH', 'DELETE'].includes(req.method) || req.body?.expectedFingerprint === undefined) return next();
  let mapId;
  let decodedPath;
  try { decodedPath = decodeURIComponent(req.path); } catch { return next(); }
  const mapMatch = /^\/api\/maps\/([^/]+)(?:\/(?:layers|reorder|directions|features\/reorder))?\/?$/.exec(decodedPath);
  const layerMatch = /^\/api\/layers\/([^/]+)(?:\/(?:style|features(?:\/bulk)?))?\/?$/.exec(decodedPath);
  const featureMatch = /^\/api\/features\/([^/]+)(?:\/move)?\/?$/.exec(decodedPath);
  if (mapMatch) mapId = id(mapMatch[1]);
  else if (layerMatch) mapId = db.prepare('SELECT map_id FROM layers WHERE id = ?').get(id(layerMatch[1]))?.map_id;
  else if (featureMatch) mapId = db.prepare('SELECT l.map_id FROM features f JOIN layers l ON l.id = f.layer_id WHERE f.id = ?').get(id(featureMatch[1]))?.map_id;
  if (mapId) {
    if (!assertEditor(req, res, mapId)) return;
    if (!assertFingerprintMatch(req, res, getMap(mapId))) return;
  }
  next();
});

function findFeatureInMap(map, featureId) {
  for (const layer of map?.layers || []) {
    const feature = (layer.features || []).find((item) => item.id === featureId);
    if (feature) return { ...feature, layerId: layer.id };
  }
  return null;
}

function findLayerInMap(map, layerId) {
  return (map?.layers || []).find((layer) => layer.id === layerId) || null;
}

function emitMapOp(mapId, action, actor, { entity = null, entityId = null, version = null } = {}) {
  const map = getMap(mapId);
  broadcastMapOp(mapId, {
    ...createMapOp({ action, actor, entity, entityId, version }),
    ...(map ? { mapVersion: map.version, contentFingerprint: map.contentFingerprint } : {}),
  });
}

function safeUnlink(filePath) {
  try {
    unlinkSync(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn(`Unable to remove media file ${filePath}: ${error.message}`);
  }
}

function cleanupTemporaryFiles(files = []) {
  for (const file of files) {
    if (file?.path) safeUnlink(file.path);
  }
}

function deleteStoredFiles(attachments = []) {
  for (const attachment of attachments) {
    if (attachment?.stored_name) safeUnlink(path.join(uploadsDir, attachment.stored_name));
  }
}

function coverPath(storedName) {
  return path.join(coversDir, path.basename(String(storedName || '')));
}

function deleteCoverFile(storedName) {
  if (storedName) safeUnlink(coverPath(storedName));
}

function avatarPath(storedName) {
  return path.join(avatarsDir, path.basename(String(storedName || '')));
}

function deleteAvatarFile(storedName) {
  if (storedName) safeUnlink(avatarPath(storedName));
}

function homeBackgroundPath(storedName) {
  return path.join(homeBackgroundsDir, path.basename(String(storedName || '')));
}

function deleteHomeBackgroundFile(storedName) {
  if (storedName) safeUnlink(homeBackgroundPath(storedName));
}

function deleteUnusedHomeBackgroundFiles(storedNames = []) {
  for (const storedName of new Set(storedNames.filter(Boolean))) {
    if (!isHomeBackgroundStoredNameInUse(storedName)) {
      deleteHomeBackgroundFile(storedName);
    }
  }
}

function projectMetadataInput(body) {
  const metadata = {};
  for (const key of ['name', 'description']) {
    if (Object.hasOwn(body || {}, key)) metadata[key] = body[key];
  }
  return metadata;
}

function mapMetadataInput(body) {
  const metadata = {};
  if (Object.hasOwn(body || {}, 'name')) {
    metadata.name = String(body.name ?? '').trim();
    if (!metadata.name) throw httpError('地图名称不能为空');
    if (metadata.name.length > MAX_MAP_NAME_LENGTH) {
      throw httpError(`地图名称不能超过 ${MAX_MAP_NAME_LENGTH} 个字符`);
    }
  }
  if (Object.hasOwn(body || {}, 'description')) {
    metadata.description = String(body.description ?? '');
    if (metadata.description.length > MAX_MAP_DESCRIPTION_LENGTH) {
      throw httpError(`地图描述不能超过 ${MAX_MAP_DESCRIPTION_LENGTH} 个字符`);
    }
  }
  if (Object.hasOwn(body || {}, 'base_map')) {
    if (typeof body.base_map !== 'string' || !BASE_MAP_KEYS.includes(body.base_map)) {
      throw httpError('不支持的底图样式');
    }
    metadata.base_map = body.base_map;
  }
  if (Object.hasOwn(body || {}, 'base_map_features')) {
    if (!Array.isArray(body.base_map_features) || body.base_map_features.some((feature) => !BASE_MAP_FEATURES.includes(feature))) {
      throw httpError('地图显示内容必须是有效的要素数组');
    }
    metadata.base_map_features = normalizeBaseMapFeatures(body.base_map_features);
  }
  return metadata;
}

async function prepareCoverFile(file) {
  if (!file?.path) throw httpError('请选择封面图片');
  const detected = await fileTypeFromFile(file.path);
  const extension = supportedCoverTypes.get(detected?.mime);
  if (!extension) throw httpError('封面仅支持 JPEG、PNG、WebP、GIF 或 AVIF 图片', 415);
  return `${crypto.randomBytes(16).toString('hex')}.${extension}`;
}

async function prepareAvatarFile(file) {
  if (!file?.path) throw httpError('请选择头像图片');
  const detected = await fileTypeFromFile(file.path);
  const extension = supportedCoverTypes.get(detected?.mime);
  if (!extension) throw httpError('头像仅支持 JPEG、PNG、WebP、GIF 或 AVIF 图片', 415);
  return `${crypto.randomBytes(16).toString('hex')}.${extension}`;
}

async function prepareHomeBackgroundFile(file) {
  if (!file?.path) throw httpError('请选择主页背景图片');
  const detected = await fileTypeFromFile(file.path);
  const extension = supportedCoverTypes.get(detected?.mime);
  if (!extension) throw httpError('主页背景仅支持 JPEG、PNG、WebP、GIF 或 AVIF 图片', 415);
  return `${crypto.randomBytes(16).toString('hex')}.${extension}`;
}

function sendCover(req, res, storedName) {
  if (!storedName || !existsSync(coverPath(storedName))) return notFound(res, '封面不存在');
  if (req.query.v && req.query.v !== storedName) return notFound(res, '封面不存在');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(coverPath(storedName));
}

function sendAvatar(req, res, storedName) {
  if (!storedName || !existsSync(avatarPath(storedName))) return notFound(res, '头像不存在');
  if (req.query.v && req.query.v !== storedName) return notFound(res, '头像不存在');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(avatarPath(storedName));
}

function sendHomeBackground(req, res, storedName) {
  if (!storedName || !existsSync(homeBackgroundPath(storedName))) return notFound(res, '主页背景不存在');
  if (req.query.v && req.query.v !== storedName) return notFound(res, '主页背景不存在');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(homeBackgroundPath(storedName));
}

function requireProjectCoverManager(req, res, next) {
  const projectId = id(req.params.projectId);
  if (!db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId)) return notFound(res, '项目不存在');
  if (!canEditProject(req.user, projectId)) return res.status(403).json({ error: '仅项目所有者或管理员可修改项目封面' });
  next();
}

function requireMapCoverEditor(req, res, next) {
  const mapId = id(req.params.mapId);
  if (!db.prepare('SELECT 1 FROM maps WHERE id = ? AND deleted_at IS NULL').get(mapId)) return notFound(res, '地图不存在');
  if (!canEditMap(req.user, mapId)) return res.status(403).json({ error: '无权修改该地图封面' });
  next();
}

function cleanOriginalName(value) {
  const originalName = path.basename(String(value || 'media'));
  const cleaned = Array.from(originalName, (character) => character.charCodeAt(0) < 32 || invalidFileNameCharacters.has(character) ? '_' : character).join('');
  return cleaned.slice(0, 180) || 'media';
}

function normalizeHomeSlideTitle(title) {
  if (typeof title !== 'string') throw httpError('每个主页标题必须为字符串');
  const normalized = title.replace(/\r\n?/g, '\n').trim();
  if (normalized.length > 120) throw httpError('每个主页标题不能超过 120 个字符');
  if (normalized.split('\n').length > 2) throw httpError('每个主页标题最多 2 行');
  return normalized;
}

function normalizeHomeHeroTitles(value) {
  if (!Array.isArray(value)) throw httpError('titles 必须为数组');
  if (value.length === 0) return ['', '', ''];
  if (value.length !== 3) throw httpError('titles 必须包含 3 个标题');
  return value.map(normalizeHomeSlideTitle);
}

function normalizeHomeSlides(value) {
  if (!Array.isArray(value)) throw httpError('slides 必须为数组');
  if (value.length === 0) throw httpError('主页轮播至少需要保留 1 张');
  if (value.length > 100) throw httpError('主页轮播不能超过 100 张');
  const ids = new Set();
  return value.map((slide) => {
    if (!slide || typeof slide !== 'object' || Array.isArray(slide)) {
      throw httpError('每张主页轮播必须包含 id 和 title');
    }
    const idValue = typeof slide.id === 'string' ? slide.id.trim() : '';
    if (
      !/^[A-Za-z0-9_-]{1,64}$/.test(idValue) ||
      /^\d+$/.test(idValue)
    ) {
      throw httpError('主页轮播 id 格式无效');
    }
    if (ids.has(idValue)) throw httpError('主页轮播 id 不能重复');
    ids.add(idValue);
    return { id: idValue, title: normalizeHomeSlideTitle(slide.title) };
  });
}

function parseHomeSlideReference(req) {
  if (!Object.hasOwn(req.query || {}, 'slide')) return null;
  const reference = req.query.slide;
  if (
    typeof reference !== 'string' ||
    !reference ||
    (!/^[0-2]$/.test(reference) && !/^[A-Za-z0-9_-]{1,64}$/.test(reference))
  ) {
    throw httpError('无效主页轮播 id');
  }
  return reference;
}

function resolveHomeBackgroundSlide(req, res, next) {
  try {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!row) return notFound(res, '用户不存在');
    const reference = parseHomeSlideReference(req);
    const slide = reference == null ? null : resolveUserHomeSlide(row, reference);
    if (reference != null && !slide) return notFound(res, '主页轮播页不存在');
    req.homeBackgroundUserRow = row;
    req.homeSlideId = slide?.id || null;
    next();
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
}

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'open-my-map', time: now() }));

// —— 鉴权 ——
app.get('/api/auth/me', (req, res) => res.json({ user: req.user || null }));

app.patch('/api/auth/me', requireUser, (req, res) => {
  try {
    const user = updateProfile(req.user.id, req.body);
    res.json({ user });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.post('/api/auth/me/avatar', requireUser, singleAvatarUpload, asyncRoute(async (req, res) => {
  const storedName = await prepareAvatarFile(req.file);
  const current = db.prepare('SELECT avatar_stored_name, status FROM users WHERE id = ?').get(req.user.id);
  if (!current) throw httpError('用户不存在', 404);
  if (current.status !== 'active') throw httpError('该账号已停用', 403);
  const destination = avatarPath(storedName);
  renameSync(req.file.path, destination);
  let updated;
  try {
    updated = updateUserAvatar(req.user.id, storedName);
  } catch (error) {
    deleteAvatarFile(storedName);
    throw error;
  }
  deleteAvatarFile(updated.previousAvatarStoredName);
  audit('avatar', 'user', req.user.id, '更新自定义头像');
  res.json({ user: updated.user });
}));

app.delete('/api/auth/me/avatar', requireUser, (req, res) => {
  try {
    const updated = updateUserAvatar(req.user.id, null);
    deleteAvatarFile(updated.previousAvatarStoredName);
    if (updated.previousAvatarStoredName) audit('reset-avatar', 'user', req.user.id, '恢复默认账号头像');
    res.json({ user: updated.user });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.get('/api/users/:userId/avatar', requireUser, (req, res) => {
  const user = db.prepare('SELECT avatar_stored_name FROM users WHERE id = ?').get(id(req.params.userId));
  if (!user) return notFound(res, '用户不存在');
  return sendAvatar(req, res, user.avatar_stored_name);
});

app.get('/api/auth/me/home-background', requireUser, resolveHomeBackgroundSlide, (req, res) => {
  const slides = getUserHomeSlides(req.homeBackgroundUserRow);
  const slide = req.homeSlideId
    ? slides.find((item) => item.id === req.homeSlideId)
    : slides[0];
  return sendHomeBackground(req, res, slide?.backgroundStoredName);
});

app.post('/api/auth/me/home-background', requireUser, resolveHomeBackgroundSlide, singleHomeBackgroundUpload, asyncRoute(async (req, res) => {
  const storedName = await prepareHomeBackgroundFile(req.file);
  const current = req.homeBackgroundUserRow;
  if (current.status !== 'active') throw httpError('该账号已停用', 403);
  const destination = homeBackgroundPath(storedName);
  renameSync(req.file.path, destination);
  let updated;
  try {
    updated = updateUserHomeSlideBackground(
      req.user.id,
      req.homeSlideId,
      storedName,
    );
  } catch (error) {
    deleteHomeBackgroundFile(storedName);
    throw error;
  }
  deleteUnusedHomeBackgroundFiles(updated.previousHomeBackgroundStoredNames);
  audit(
    'home-background',
    'user',
    req.user.id,
    req.homeSlideId ? `更新主页轮播 ${req.homeSlideId} 背景图片` : '更新全部主页轮播背景图片',
  );
  res.json({ user: updated.user });
}));

app.delete('/api/auth/me/home-background', requireUser, resolveHomeBackgroundSlide, (req, res) => {
  try {
    const updated = updateUserHomeSlideBackground(
      req.user.id,
      req.homeSlideId,
      null,
    );
    deleteUnusedHomeBackgroundFiles(updated.previousHomeBackgroundStoredNames);
    if (updated.previousHomeBackgroundStoredNames.length) {
      audit(
        'reset-home-background',
        'user',
        req.user.id,
        req.homeSlideId ? `恢复主页轮播 ${req.homeSlideId} 默认背景` : '恢复全部主页轮播默认背景',
      );
    }
    res.json({ user: updated.user });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.patch('/api/auth/me/home-appearance', requireUser, (req, res) => {
  try {
    let user;
    let removedHomeBackgroundStoredNames = [];
    if (Object.hasOwn(req.body || {}, 'slides')) {
      const slides = normalizeHomeSlides(req.body.slides);
      const updated = updateUserHomeSlides(req.user.id, slides);
      user = updated.user;
      removedHomeBackgroundStoredNames = updated.removedHomeBackgroundStoredNames;
    } else {
      const titles = normalizeHomeHeroTitles(req.body?.titles);
      user = updateUserHomeHeroTitles(req.user.id, titles);
    }
    deleteUnusedHomeBackgroundFiles(removedHomeBackgroundStoredNames);
    audit('home-appearance', 'user', req.user.id, '更新主页轮播内容');
    res.json({ user });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.post('/api/auth/password', requireUser, (req, res) => {
  try {
    changePassword(req.user.id, {
      currentPassword: req.body.currentPassword,
      newPassword: req.body.newPassword,
    });
    res.json({ ok: true });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.post('/api/auth/register', asyncRoute(async (req, res) => {
  try {
    const { user, sessionId } = registerUser({
      name: req.body.name,
      email: req.body.email,
      password: req.body.password,
    }, req);
    res.status(201).json({ user, sessionId });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
}));

app.post('/api/auth/login', asyncRoute(async (req, res) => {
  try {
    const { user, sessionId } = loginWithEmail(String(req.body.email || ''), req.body.password, req);
    res.json({ user, sessionId });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
}));

app.post('/api/auth/forgot-password', asyncRoute(async (req, res) => {
  try {
    // Express only honors forwarded addresses when a trusted proxy is configured.
    const ipAddress = String(req.ip || req.socket?.remoteAddress || '').trim();
    await requestPasswordReset(req.body?.email, {
      deliver: getPasswordResetDelivery(),
      ipAddress,
    });
    res.status(202).json({ ok: true });
  } catch (error) {
    if ([429, 503].includes(error.status)) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error('Password reset request failed');
    res.status(500).json({ error: '密码找回请求处理失败' });
  }
}));

app.post('/api/auth/reset-password', (req, res) => {
  try {
    const result = resetPasswordWithToken(req.body?.token, req.body?.password);
    disconnectRealtimeUser(result.userId);
    res.json({ ok: true });
  } catch (error) {
    if (error.status === 400) {
      return res.status(400).json({ error: error.message, ...(error.code ? { code: error.code } : {}) });
    }
    console.error('Password reset failed');
    res.status(500).json({ error: '密码重置失败' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  if (req.sessionId) logoutSession(req.sessionId);
  res.json({ ok: true });
});

app.get('/api/auth/sessions', requireUser, (req, res) => res.json(mySessions(req.user.id)));

app.delete('/api/auth/sessions', requireUser, (req, res) => {
  revokeAllSessions(req.user.id);
  res.json({ ok: true });
});

app.get('/api/maps', requireUser, (req, res) => res.json(listVisibleMaps(req.user)));
// 静态回收站路径必须先于 /api/maps/:mapId。
app.get('/api/maps/trash', requireUser, (req, res) => res.json(listVisibleTrashMaps(req.user)));
app.get('/api/projects', requireUser, (req, res) => res.json(listVisibleProjects(req.user)));

app.post('/api/projects', requireUser, (req, res) => {
  const project = createProjectOwnedBy(req.user, {
    name: req.body.name,
    description: req.body.description,
  });
  res.status(201).json(project);
});

app.patch('/api/projects/:projectId', requireUser, (req, res) => {
  try {
    const expectedVersion = readProjectExpectedVersion(req.body);
    res.json(updateProjectMetadata(id(req.params.projectId), req.body, req.user, expectedVersion));
  } catch (error) {
    sendProjectMutationError(res, error);
  }
});

app.delete('/api/projects/:projectId', requireUser, (req, res) => {
  try {
    const deleted = deleteEmptyProject(id(req.params.projectId), req.user);
    deleteCoverFile(deleted.coverStoredName);
    res.status(204).end();
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.get('/api/projects/:projectId/cover', requireUser, (req, res) => {
  const projectId = id(req.params.projectId);
  const project = db.prepare('SELECT cover_stored_name FROM projects WHERE id = ?').get(projectId);
  if (!project) return notFound(res, '项目不存在');
  if (!canAccessProject(req.user, projectId)) return res.status(403).json({ error: '无权查看该项目封面' });
  return sendCover(req, res, project.cover_stored_name);
});

app.post('/api/projects/:projectId/cover', requireUser, requireProjectCoverManager, singleCoverUpload, asyncRoute(async (req, res) => {
  const projectId = id(req.params.projectId);
  const expectedVersion = readProjectExpectedVersion(req.body);
  const metadata = projectMetadataInput(req.body);
  const storedName = await prepareCoverFile(req.file);
  const destination = coverPath(storedName);
  renameSync(req.file.path, destination);
  let updated;
  try {
    updated = updateProjectMetadataAndCover(projectId, metadata, req.user, storedName, expectedVersion);
  } catch (error) {
    deleteCoverFile(storedName);
    throw error;
  }
  deleteCoverFile(updated.previousCoverStoredName);
  audit('cover', 'project', projectId, updated.metadataChanged ? '更新项目元数据和封面' : '更新项目封面');
  res.json(updated.project);
}));

app.delete('/api/projects/:projectId/cover', requireUser, requireProjectCoverManager, (req, res) => {
  try {
    const projectId = id(req.params.projectId);
    const project = db.prepare('SELECT cover_stored_name, version FROM projects WHERE id = ?').get(projectId);
    if (!project) return notFound(res, '项目不存在');
    if (!canEditProject(req.user, projectId)) return res.status(403).json({ error: '仅项目所有者或管理员可修改项目封面' });
    const expectedVersion = readProjectExpectedVersion(req.body);
    const metadata = projectMetadataInput(req.body);
    const hasMetadata = Object.keys(metadata).length > 0;
    if (!project.cover_stored_name && !hasMetadata) {
      const latest = projectListItem(projectId, req.user);
      if (expectedVersion !== undefined && latest.version !== expectedVersion) {
        return res.status(409).json({
          error: '项目已被他人更新，请基于最新版本继续编辑',
          conflict: true,
          latest,
          currentVersion: latest.version,
        });
      }
      return res.json(latest);
    }
    const updated = updateProjectMetadataAndCover(projectId, metadata, req.user, null, expectedVersion);
    deleteCoverFile(updated.previousCoverStoredName);
    audit('reset-cover', 'project', projectId, hasMetadata ? '更新项目元数据并恢复默认封面' : '恢复默认项目封面');
    return res.json(updated.project);
  } catch (error) {
    return sendProjectMutationError(res, error);
  }
});

app.post('/api/projects/:projectId/members', requireUser, (req, res) => {
  try {
    const member = inviteProjectMember(id(req.params.projectId), {
      email: req.body.email,
      role: req.body.role,
      actor: req.user,
    });
    res.status(201).json(member);
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.get('/api/projects/:projectId/members', requireUser, (req, res) => {
  try {
    res.json(listProjectMembers(id(req.params.projectId), req.user));
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.patch('/api/projects/:projectId/members/:userId', requireUser, (req, res) => {
  try {
    const member = updateProjectMemberRole(
      id(req.params.projectId),
      id(req.params.userId),
      req.body.role,
      req.user,
    );
    res.json(member);
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.delete('/api/projects/:projectId/members/:userId', requireUser, (req, res) => {
  try {
    removeProjectMember(id(req.params.projectId), id(req.params.userId), req.user);
    res.status(204).end();
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.post('/api/projects/:projectId/transfer', requireUser, (req, res) => {
  try {
    const members = transferProjectOwnership(
      id(req.params.projectId),
      id(req.body.userId ?? req.body.toUserId),
      req.user,
    );
    res.json(members);
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.post('/api/maps', requireUser, (req, res) => {
  const created = now();
  const name = String(req.body.name || '无标题地图').trim().slice(0, MAX_MAP_NAME_LENGTH) || '无标题地图';
  // 选择目标项目：优先指定，否则取用户可编辑的第一个项目。
  let projectId;
  const requestedProjectId = id(req.body.projectId ?? req.body.project_id);
  if (requestedProjectId) {
    const project = db.prepare('SELECT status FROM projects WHERE id = ?').get(requestedProjectId);
    if (!project) return notFound(res, '项目不存在');
    if (project.status !== 'active') return res.status(400).json({ error: '已归档项目不能创建地图' });
    const membership = db.prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?').get(requestedProjectId, req.user.id);
    if (req.user.role !== 'admin' && membership?.role !== 'owner' && membership?.role !== 'editor') {
      return res.status(403).json({ error: '无权在该项目创建地图' });
    }
    projectId = requestedProjectId;
  } else {
    const candidates = listVisibleProjects(req.user);
    const editable = req.user.role === 'admin'
      ? candidates
      : candidates.filter((p) => {
        const row = db.prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?').get(p.id, req.user.id);
        return row?.role === 'owner' || row?.role === 'editor';
      });
    projectId = editable[0]?.id || null;
  }
  if (!projectId) return res.status(400).json({ error: '当前账号没有可创建地图的项目，请联系项目负责人或数据管理员' });
  const result = db.prepare(`
    INSERT INTO maps (name, description, owner, visibility, base_map, center_lat, center_lng, zoom, created_at, updated_at, project_id, created_by_user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(name, String(req.body.description || ''), req.user.displayName || req.user.name, 'private', 'standard', 31.2304, 121.4737, 11, created, created, projectId, req.user.id);
  const mapId = Number(result.lastInsertRowid);
  const layerResult = db.prepare(`
    INSERT INTO layers (map_id, name, visible, position, style_json, created_at, updated_at)
    VALUES (?, '无标题图层', 1, 0, ?, ?, ?)
  `).run(mapId, JSON.stringify({ color: '#1a73e8' }), created, created);
  audit('create', 'map', mapId, `创建地图“${name}”，默认图层 ${Number(layerResult.lastInsertRowid)}`);
  res.status(201).json(getMap(mapId));
});

app.get('/api/maps/:mapId', (req, res) => {
  const mapId = id(req.params.mapId);
  const map = getMap(mapId);
  if (!map) return notFound(res, '地图不存在');
  // 公开链接访问由 /api/public/:token 承担；此处需登录且具备查看权限。
  if (!req.user) return res.status(401).json({ error: '请先登录' });
  if (req.user.role !== 'admin') {
    const membership = db.prepare(`
      SELECT role FROM project_members pm
      JOIN maps m ON m.project_id = pm.project_id
      WHERE m.id = ? AND pm.user_id = ?
    `).get(mapId, req.user.id);
    if (!membership) return res.status(403).json({ error: '无权查看该地图' });
  }
  res.json(map);
});

app.get('/api/maps/:mapId/preview', requireUser, (req, res) => {
  const mapId = id(req.params.mapId);
  const mapRecord = db.prepare('SELECT deleted_at FROM maps WHERE id = ?').get(mapId);
  if (!mapRecord) return notFound(res, '地图不存在');
  const allowed = mapRecord.deleted_at ? canManageMap(req.user, mapId) : canViewMap(req.user, mapId);
  if (!allowed) return res.status(403).json({ error: '无权查看该地图预览' });
  const preview = getMapPreview(mapId);
  if (!preview) return notFound(res, '地图不存在');
  res.set('Cache-Control', 'private, no-store');
  return res.json(preview);
});

app.get('/api/maps/:mapId/cover', requireUser, (req, res) => {
  const mapId = id(req.params.mapId);
  const map = db.prepare('SELECT deleted_at, cover_stored_name FROM maps WHERE id = ?').get(mapId);
  if (!map) return notFound(res, '地图不存在');
  const allowed = map.deleted_at ? canManageMap(req.user, mapId) : canViewMap(req.user, mapId);
  if (!allowed) return res.status(403).json({ error: '无权查看该地图封面' });
  return sendCover(req, res, map.cover_stored_name);
});

app.post('/api/maps/:mapId/cover', requireUser, requireMapCoverEditor, singleCoverUpload, asyncRoute(async (req, res) => {
  const mapId = id(req.params.mapId);
  const metadata = mapMetadataInput(req.body);
  const storedName = await prepareCoverFile(req.file);
  // File inspection yields to the event loop. Re-check the mutable map state and
  // permissions afterwards, then keep the final validation and write synchronous.
  const existing = db.prepare('SELECT cover_stored_name FROM maps WHERE id = ? AND deleted_at IS NULL').get(mapId);
  if (!existing) throw httpError('地图不存在', 404);
  if (!canEditMap(req.user, mapId)) throw httpError('无权修改该地图封面', 403);
  const latest = getMap(mapId);
  if (!assertVersionMatch(req, res, latest.version, latest)) {
    cleanupTemporaryFiles([req.file].filter(Boolean));
    return;
  }
  const destination = coverPath(storedName);
  renameSync(req.file.path, destination);
  const updatedAt = now();
  try {
    db.prepare(`
      UPDATE maps
      SET name = ?, description = ?, cover_stored_name = ?, updated_at = ?, version = version + 1
      WHERE id = ?
    `).run(metadata.name ?? latest.name, metadata.description ?? latest.description, storedName, updatedAt, mapId);
  } catch (error) {
    deleteCoverFile(storedName);
    throw error;
  }
  deleteCoverFile(existing.cover_stored_name);
  audit('cover', 'map', mapId, Object.keys(metadata).length ? '更新地图元数据和封面' : '更新地图封面');
  const map = getMap(mapId);
  emitMapOp(mapId, 'map.updated', req.user, { entity: map, version: map.version });
  res.json(map);
}));

app.delete('/api/maps/:mapId/cover', requireUser, requireMapCoverEditor, (req, res) => {
  const mapId = id(req.params.mapId);
  const existing = db.prepare('SELECT cover_stored_name FROM maps WHERE id = ? AND deleted_at IS NULL').get(mapId);
  if (!existing) return notFound(res, '地图不存在');
  if (!canEditMap(req.user, mapId)) return res.status(403).json({ error: '无权修改该地图封面' });
  const latest = getMap(mapId);
  if (!assertVersionMatch(req, res, latest.version, latest)) return;
  let metadata;
  try {
    metadata = mapMetadataInput(req.body);
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message });
  }
  if (!existing.cover_stored_name && Object.keys(metadata).length === 0) return res.json(latest);

  const updatedAt = now();
  db.prepare(`
    UPDATE maps
    SET name = ?, description = ?, cover_stored_name = NULL, updated_at = ?, version = version + 1
    WHERE id = ?
  `).run(metadata.name ?? latest.name, metadata.description ?? latest.description, updatedAt, mapId);
  deleteCoverFile(existing.cover_stored_name);
  audit('reset-cover', 'map', mapId, Object.keys(metadata).length ? '更新地图元数据并恢复默认封面' : '恢复默认地图封面');
  const map = getMap(mapId);
  emitMapOp(mapId, 'map.updated', req.user, { entity: map, version: map.version });
  return res.json(map);
});

// 校验当前用户对某地图是否具备编辑权限（owner/editor 或 data_admin）。
// 通过返回 true；失败时已写入 401/403 响应并返回 false。
function assertEditor(req, res, mapId) {
  if (!req.user) { res.status(401).json({ error: '请先登录' }); return false; }
  if (!db.prepare('SELECT 1 FROM maps WHERE id = ? AND deleted_at IS NULL').get(mapId)) {
    notFound(res, '地图不存在');
    return false;
  }
  if (req.user.role === 'admin') return true;
  const membership = db.prepare(`
    SELECT role FROM project_members pm
    JOIN maps m ON m.project_id = pm.project_id
    WHERE m.id = ? AND pm.user_id = ?
  `).get(mapId, req.user.id);
  if (membership?.role === 'owner' || membership?.role === 'editor') return true;
  res.status(403).json({ error: '无权修改该地图' });
  return false;
}

app.patch('/api/maps/:mapId/favorite', requireUser, (req, res) => {
  const mapId = id(req.params.mapId);
  if (!getMap(mapId)) return notFound(res, '地图不存在');
  if (typeof req.body?.favorite !== 'boolean') return res.status(400).json({ error: 'favorite 必须为布尔值' });
  res.json(setMapFavorite(req.user, mapId, req.body.favorite));
});

app.post('/api/maps/:mapId/trash', requireUser, (req, res) => {
  const mapId = id(req.params.mapId);
  const existing = db.prepare('SELECT name, deleted_at FROM maps WHERE id = ?').get(mapId);
  if (!existing) return notFound(res, '地图不存在');
  if (!canManageMap(req.user, mapId)) return res.status(403).json({ error: '仅项目所有者或管理员可将地图移至回收站' });
  if (!existing.deleted_at) {
    const deletedAt = now();
    db.prepare('UPDATE maps SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ?').run(deletedAt, deletedAt, mapId);
    audit('trash', 'map', mapId, `地图“${existing.name}”移至回收站`);
    // 与现有编辑器的删除事件兼容，同时移出实时协作房间。
    emitMapOp(mapId, 'map.deleted', req.user, { entityId: mapId });
  }
  // 管理操作返回完整地图数据，不扩大管理员的个人回收站范围。
  res.json(getTrashedMapForUser(req.user, mapId));
});

app.post('/api/maps/:mapId/restore', requireUser, (req, res) => {
  const mapId = id(req.params.mapId);
  const existing = db.prepare('SELECT name, deleted_at FROM maps WHERE id = ?').get(mapId);
  if (!existing) return notFound(res, '地图不存在');
  if (!canManageMap(req.user, mapId)) return res.status(403).json({ error: '仅项目所有者或管理员可恢复地图' });
  if (existing.deleted_at) {
    db.prepare('UPDATE maps SET deleted_at = NULL, updated_at = ?, version = version + 1 WHERE id = ?').run(now(), mapId);
    audit('restore', 'map', mapId, `恢复地图“${existing.name}”`);
  }
  res.json(getMap(mapId));
});

app.patch('/api/maps/:mapId', (req, res) => {
  const mapId = id(req.params.mapId);
  const existing = getMap(mapId);
  if (!existing) return notFound(res, '地图不存在');
  if (!assertEditor(req, res, mapId)) return;
  if (!assertVersionMatch(req, res, existing.version, existing)) return;
  let metadata;
  try {
    metadata = mapMetadataInput(req.body);
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message });
  }
  const allowed = ['name', 'description', 'owner', 'visibility', 'base_map', 'base_map_features', 'center_lat', 'center_lng', 'zoom'];
  const fields = [];
  const values = [];
  for (const key of allowed) {
    if (Object.hasOwn(req.body, key)) {
      fields.push(`${key === 'base_map_features' ? 'base_map_features_json' : key} = ?`);
      const value = Object.hasOwn(metadata, key) ? metadata[key] : req.body[key];
      values.push(key === 'base_map_features' ? JSON.stringify(value) : value);
    }
  }
  if (fields.length) {
    fields.push('version = version + 1', 'updated_at = ?');
    values.push(now(), mapId);
    db.prepare(`UPDATE maps SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    audit('update', 'map', mapId, `更新字段：${fields.slice(0, -2).join(', ')}`);
  }
  const map = getMap(mapId);
  emitMapOp(mapId, 'map.updated', req.user, { entity: map, version: map.version });
  res.json(map);
});

app.delete('/api/maps/:mapId', (req, res) => {
  const mapId = id(req.params.mapId);
  const existing = db.prepare('SELECT name, deleted_at, cover_stored_name FROM maps WHERE id = ?').get(mapId);
  if (!existing) return notFound(res, '地图不存在');
  if (existing.deleted_at) {
    if (!req.user) return res.status(401).json({ error: '请先登录' });
    if (!canManageMap(req.user, mapId)) return res.status(403).json({ error: '仅项目所有者或管理员可永久删除地图' });
  } else if (!assertEditor(req, res, mapId)) return;
  const attachments = db.prepare(`
    SELECT a.stored_name FROM attachments a
    JOIN features f ON f.id = a.feature_id
    JOIN layers l ON l.id = f.layer_id
    WHERE l.map_id = ?
  `).all(mapId);
  db.prepare('DELETE FROM maps WHERE id = ?').run(mapId);
  deleteStoredFiles(attachments);
  deleteCoverFile(existing.cover_stored_name);
  audit('delete', 'map', mapId, `删除地图“${existing.name}”`);
  emitMapOp(mapId, 'map.deleted', req.user, { entityId: mapId });
  res.status(204).end();
});

app.post('/api/maps/:mapId/checkpoints', (req, res) => {
  const mapId = id(req.params.mapId);
  if (!assertEditor(req, res, mapId)) return;
  if (!assertFingerprintMatch(req, res, getMap(mapId))) return;
  res.status(201).json(createContentCheckpoint(mapId, req.user.id));
});

app.post('/api/maps/:mapId/restore-checkpoint', (req, res) => {
  const mapId = id(req.params.mapId);
  if (!assertEditor(req, res, mapId)) return;
  const result = restoreContentCheckpoint(mapId, req.user.id, req.body?.token, req.body?.expectedFingerprint);
  audit('restore-history', 'map', mapId, '原子恢复当前用户的地图内容历史');
  emitMapOp(mapId, 'map.updated', req.user, { entity: result.map, version: result.map.version });
  res.json(result);
});

app.post('/api/maps/:mapId/reorder', (req, res) => {
  const mapId = id(req.params.mapId);
  if (!assertEditor(req, res, mapId)) return;
  const latest = getMap(mapId);
  if (!assertVersionMatch(req, res, latest.version, latest)) return;
  const map = reorderMapLayers(mapId, req.body?.layerIds);
  audit('reorder', 'map', mapId, '调整图层顺序');
  emitMapOp(mapId, 'map.updated', req.user, { entity: map, version: map.version });
  res.json(map);
});

app.post('/api/maps/:mapId/story-order', (req, res) => {
  const mapId = id(req.params.mapId);
  if (!assertEditor(req, res, mapId)) return;
  if (!assertStoryOrderGuards(req, res)) return;
  const latest = getMap(mapId);
  if (!assertFingerprintMatch(req, res, latest)) return;
  if (!assertVersionMatch(req, res, latest.version, latest)) return;
  const map = updateMapStoryOrder(mapId, req.body?.featureIds);
  audit('story-order', 'map', mapId, '调整分享故事顺序');
  emitMapOp(mapId, 'map.updated', req.user, { entity: map, version: map.version });
  res.json(map);
});

app.post('/api/maps/:mapId/features/reorder', (req, res) => {
  const mapId = id(req.params.mapId);
  if (!assertEditor(req, res, mapId)) return;
  const latest = getMap(mapId);
  if (!assertVersionMatch(req, res, latest.version, latest)) return;
  const map = reorderLayerFeatures(mapId, req.body?.layerId, req.body?.featureIds);
  audit('reorder', 'layer', req.body.layerId, '调整要素顺序');
  emitMapOp(mapId, 'map.updated', req.user, { entity: map, version: map.version });
  res.json(map);
});

app.post('/api/maps/:mapId/directions', (req, res) => {
  const mapId = id(req.params.mapId);
  if (!assertEditor(req, res, mapId)) return;
  const map = saveMapDirections(mapId, req.body || {});
  audit(map.createdFeatureId ? 'create-directions' : 'update-directions', 'layer', map.savedLayerId, '原子保存独立路线图层');
  emitMapOp(mapId, 'map.updated', req.user, { entity: map, version: map.version });
  res.status(map.createdFeatureId ? 201 : 200).json(map);
});

app.post('/api/maps/:mapId/layers', (req, res) => {
  const mapId = id(req.params.mapId);
  if (!db.prepare('SELECT 1 FROM maps WHERE id = ?').get(mapId)) return notFound(res, '地图不存在');
  if (!assertEditor(req, res, mapId)) return;
  if (req.body.kind !== undefined && req.body.kind !== 'features') return res.status(400).json({ error: '请通过路线保存接口创建路线图层' });
  const created = now();
  const position = Number(db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS position FROM layers WHERE map_id = ?').get(mapId).position);
  const name = String(req.body.name || '无标题图层').trim().slice(0, 120) || '无标题图层';
  const result = db.prepare(`
    INSERT INTO layers (map_id, name, visible, position, style_json, created_at, updated_at, version)
    VALUES (?, ?, 1, ?, ?, ?, ?, 1)
  `).run(mapId, name, position, JSON.stringify(req.body.style || { color: '#1a73e8' }), created, created);
  db.prepare('UPDATE maps SET updated_at = ?, version = version + 1 WHERE id = ?').run(created, mapId);
  audit('create', 'layer', result.lastInsertRowid, `添加到地图 ${mapId}`);
  const map = getMap(mapId);
  const layer = findLayerInMap(map, Number(result.lastInsertRowid));
  emitMapOp(mapId, 'layer.created', req.user, { entity: layer, version: layer?.version });
  res.status(201).json({ ...map, createdLayerId: Number(result.lastInsertRowid) });
});

app.patch('/api/layers/:layerId', (req, res) => {
  const layerId = id(req.params.layerId);
  const layer = db.prepare('SELECT * FROM layers WHERE id = ?').get(layerId);
  if (!layer) return notFound(res, '图层不存在');
  if (!assertEditor(req, res, layer.map_id)) return;
  if (req.body.kind !== undefined && req.body.kind !== layer.kind) return res.status(400).json({ error: '不能更改图层类型' });
  const latestMap = getMap(layer.map_id);
  if (!assertVersionMatch(req, res, layer.version, findLayerInMap(latestMap, layerId))) return;
  const fields = [];
  const values = [];
  let customColumns;
  const keyMap = { name: 'name', visible: 'visible', position: 'position' };
  for (const [input, column] of Object.entries(keyMap)) {
    if (Object.hasOwn(req.body, input)) {
      fields.push(`${column} = ?`);
      values.push(input === 'visible' ? Number(Boolean(req.body[input])) : req.body[input]);
    }
  }
  if (Object.hasOwn(req.body, 'style')) {
    fields.push('style_json = ?');
    values.push(JSON.stringify(req.body.style || {}));
  }
  if (Object.hasOwn(req.body, 'columns')) {
    customColumns = validateCustomColumns(req.body.columns);
    fields.push('columns_json = ?');
    values.push(JSON.stringify(customColumns));
  }
  if (fields.length) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const updatedAt = now();
      fields.push('version = version + 1', 'updated_at = ?');
      values.push(updatedAt, layerId);
      db.prepare(`UPDATE layers SET ${fields.join(', ')} WHERE id = ?`).run(...values);
      if (customColumns) {
        const allowed = new Set(customColumns.map((column) => column.id));
        const updateProperties = db.prepare('UPDATE features SET properties_json = ?, version = version + 1, updated_at = ? WHERE id = ?');
        for (const feature of db.prepare('SELECT id, properties_json FROM features WHERE layer_id = ?').all(layerId)) {
          const current = JSON.parse(feature.properties_json || '{}');
          const next = Object.fromEntries(Object.entries(current).filter(([key]) => allowed.has(key)));
          if (JSON.stringify(next) !== JSON.stringify(current)) updateProperties.run(JSON.stringify(next), updatedAt, feature.id);
        }
      }
      db.prepare('UPDATE maps SET updated_at = ?, version = version + 1 WHERE id = ?').run(updatedAt, layer.map_id);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    audit('update', 'layer', layerId, `更新图层字段 ${fields.slice(0, -2).join(', ')}`);
  }
  const map = getMap(layer.map_id);
  const updated = findLayerInMap(map, layerId);
  emitMapOp(layer.map_id, 'layer.updated', req.user, { entity: updated, version: updated?.version });
  res.json(map);
});

app.patch('/api/layers/:layerId/style', (req, res) => {
  const layerId = id(req.params.layerId);
  const layer = db.prepare('SELECT * FROM layers WHERE id = ?').get(layerId);
  if (!layer) return notFound(res, '图层不存在');
  if (!assertEditor(req, res, layer.map_id)) return;
  const latest = getMap(layer.map_id);
  if (!assertVersionMatch(req, res, layer.version, findLayerInMap(latest, layerId))) return;
  const map = updateMapLayerStyle(layer.map_id, layerId, req.body?.style, req.body?.applyToFeatures ?? false);
  audit('style', 'layer', layerId, '统一图层样式');
  emitMapOp(layer.map_id, 'map.updated', req.user, { entity: map, version: map.version });
  res.json(map);
});

app.delete('/api/layers/:layerId', (req, res) => {
  const layerId = id(req.params.layerId);
  const layer = db.prepare('SELECT * FROM layers WHERE id = ?').get(layerId);
  if (!layer) return notFound(res, '图层不存在');
  if (!assertEditor(req, res, layer.map_id)) return;
  const count = Number(db.prepare('SELECT COUNT(*) AS count FROM layers WHERE map_id = ?').get(layer.map_id).count);
  if (count <= 1) return res.status(409).json({ error: '每张地图至少保留一个图层' });
  const attachments = db.prepare(`
    SELECT a.stored_name FROM attachments a
    JOIN features f ON f.id = a.feature_id
    WHERE f.layer_id = ?
  `).all(layerId);
  db.prepare('DELETE FROM layers WHERE id = ?').run(layerId);
  deleteStoredFiles(attachments);
  db.prepare('UPDATE maps SET updated_at = ?, version = version + 1 WHERE id = ?').run(now(), layer.map_id);
  audit('delete', 'layer', layerId, `从地图 ${layer.map_id} 删除`);
  emitMapOp(layer.map_id, 'layer.deleted', req.user, { entityId: layerId });
  if (req.body?.expectedFingerprint !== undefined) return res.json(getMap(layer.map_id));
  res.status(204).end();
});

function createFeature(layerId, payload) {
  const created = now();
  const geometry = payload.geometry || {};
  const type = geometry.type || payload.type;
  if (!['Point', 'LineString', 'Polygon'].includes(type)) throw new Error('不支持的几何类型');
  const position = Number(db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS position FROM features WHERE layer_id = ?').get(layerId).position);
  const layer = db.prepare('SELECT columns_json FROM layers WHERE id = ?').get(layerId);
  if (!layer) throw httpError('图层不存在', 404);
  const properties = validateFeatureProperties(payload.properties ?? {}, JSON.parse(layer.columns_json || '[]'));
  const detailBlocks = Object.hasOwn(payload, 'detail_blocks') ? validateDetailBlocks(payload.detail_blocks) : null;
  const description = detailBlocks == null ? String(payload.description || '') : detailDescription(detailBlocks);
  const result = db.prepare(`
    INSERT INTO features (layer_id, type, name, description, geometry_json, style_json, properties_json, detail_blocks_json, position, created_at, updated_at, version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(layerId, type, String(payload.name || '无标题要素').slice(0, 180), description, JSON.stringify(geometry), JSON.stringify(payload.style || {}), JSON.stringify(properties), detailBlocks == null ? null : JSON.stringify(detailBlocks), position, created, created);
  return Number(result.lastInsertRowid);
}

app.post('/api/layers/:layerId/features', (req, res) => {
  const layerId = id(req.params.layerId);
  const layer = db.prepare('SELECT * FROM layers WHERE id = ?').get(layerId);
  if (!layer) return notFound(res, '图层不存在');
  if (!assertEditor(req, res, layer.map_id)) return;
  if (layer.kind === 'directions') return res.status(400).json({ error: '路线图层只接受路线规划结果，不能添加普通要素' });
  const featureId = createFeature(layerId, req.body);
  db.prepare('UPDATE maps SET updated_at = ?, version = version + 1 WHERE id = ?').run(now(), layer.map_id);
  audit('create', 'feature', featureId, `添加到图层 ${layerId}`);
  const map = getMap(layer.map_id);
  const feature = findFeatureInMap(map, featureId);
  emitMapOp(layer.map_id, 'feature.created', req.user, { entity: feature, version: feature?.version });
  res.status(201).json({ ...map, createdFeatureId: featureId });
});

app.post('/api/maps/:mapId/import', (req, res) => {
  const mapId = id(req.params.mapId);
  if (!assertEditor(req, res, mapId)) return;
  const map = getMap(mapId);
  if (!assertFingerprintMatch(req, res, map)) return;
  const { groups, targetLayerId, fileName, format } = req.body;
  const target = targetLayerId == null ? null : map.layers.find(layer => layer.id === targetLayerId && layer.kind !== 'directions');
  if (targetLayerId != null && !target) throw httpError('请选择当前地图的普通图层', 400);
  if (!Array.isArray(groups) || !groups.length || groups.some(group => !Array.isArray(group?.features) || !Array.isArray(group.fields))) {
    throw httpError('导入数据格式有误', 400);
  }
  const total = groups.reduce((count, group) => count + group.features.length, 0);
  if (total > 2000) throw httpError('单次最多导入 2000 个要素', 400);
  const date = now();
  let position = Math.max(-1, ...map.layers.map(layer => layer.position)) + 1;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const group of groups) {
      const layerId = target?.id ?? Number(db.prepare(
        'INSERT INTO layers (map_id, name, visible, position, style_json, created_at, updated_at, version) VALUES (?, ?, 1, ?, ?, ?, ?, 1)'
      ).run(mapId, String(group.name || '导入图层'), position++, '{"color":"#1a73e8"}', date, date).lastInsertRowid);
      const columns = JSON.parse(db.prepare('SELECT columns_json FROM layers WHERE id = ?').get(layerId).columns_json || '[]');
      const byName = new Map(columns.map(column => [column.name.trim().toLowerCase(), column.id]));
      for (const name of group.fields) {
        if (typeof name !== 'string') throw httpError('字段名称无效', 400);
        const key = name.trim().toLowerCase();
        if (byName.has(key)) continue;
        const column = { id: `col_${crypto.randomUUID()}`, name };
        columns.push(column);
        byName.set(key, column.id);
      }
      db.prepare('UPDATE layers SET columns_json = ?, updated_at = ?, version = version + 1 WHERE id = ?')
        .run(JSON.stringify(validateCustomColumns(columns)), date, layerId);
      for (const feature of group.features) {
        if (!validImportGeometry(feature?.geometry)) throw httpError('要素坐标无效', 400);
        const properties = Object.fromEntries(Object.entries(feature.attributes || {}).map(([key, value]) =>
          [byName.get(key.trim().toLowerCase()), value]));
        createFeature(layerId, { name: feature.name, description: feature.description, style: feature.style, geometry: feature.geometry, properties });
      }
      db.prepare("INSERT INTO import_jobs (map_id, layer_id, file_name, format, row_count, status, created_at) VALUES (?, ?, ?, ?, ?, 'completed', ?)")
        .run(mapId, layerId, String(fileName || 'import'), String(format || 'GeoJSON').toUpperCase(), group.features.length, date);
    }
    db.prepare('UPDATE maps SET updated_at = ?, version = version + 1 WHERE id = ?').run(date, mapId);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  audit('import', 'map', mapId, `导入 ${total} 个要素`);
  const updated = getMap(mapId);
  emitMapOp(mapId, 'map.updated', req.user, { entity: updated, version: updated.version });
  res.status(201).json(updated);
});

app.post('/api/layers/:layerId/features/bulk', (req, res) => {
  const layerId = id(req.params.layerId);
  const layer = db.prepare('SELECT * FROM layers WHERE id = ?').get(layerId);
  if (!layer) return notFound(res, '图层不存在');
  if (!assertEditor(req, res, layer.map_id)) return;
  if (layer.kind === 'directions') return res.status(400).json({ error: '路线图层不支持导入普通要素' });
  const features = Array.isArray(req.body.features) ? req.body.features.slice(0, 2000) : [];
  db.exec('BEGIN');
  try {
    for (const feature of features) createFeature(layerId, feature);
    db.prepare(`
      INSERT INTO import_jobs (map_id, layer_id, file_name, format, row_count, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'completed', ?)
    `).run(layer.map_id, layerId, String(req.body.fileName || 'import'), String(req.body.format || 'GeoJSON').toUpperCase(), features.length, now());
    db.prepare('UPDATE maps SET updated_at = ?, version = version + 1 WHERE id = ?').run(now(), layer.map_id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  audit('import', 'layer', layerId, `导入 ${features.length} 个要素，文件 ${req.body.fileName || 'import'}`);
  const map = getMap(layer.map_id);
  emitMapOp(layer.map_id, 'map.updated', req.user, { entity: map, version: map.version });
  res.status(201).json(map);
});

app.patch('/api/features/:featureId', (req, res) => {
  const featureId = id(req.params.featureId);
  const feature = db.prepare(`
    SELECT f.*, l.map_id, l.kind AS layer_kind FROM features f JOIN layers l ON l.id = f.layer_id WHERE f.id = ?
  `).get(featureId);
  if (!feature) return notFound(res, '要素不存在');
  if (!assertEditor(req, res, feature.map_id)) return;
  const latestMap = getMap(feature.map_id);
  if (!assertVersionMatch(req, res, feature.version, findFeatureInMap(latestMap, featureId))) return;
  if (feature.layer_kind === 'directions') {
    validateDirectionsPayload(req.body.geometry ?? JSON.parse(feature.geometry_json), req.body.style ?? JSON.parse(feature.style_json));
  }
  const fields = [];
  const values = [];
  const sourceColumns = JSON.parse(db.prepare('SELECT columns_json FROM layers WHERE id = ?').get(feature.layer_id).columns_json || '[]');
  let nextProperties = JSON.parse(feature.properties_json || '{}');
  if (Object.hasOwn(req.body, 'properties')) {
    const patch = validateFeatureProperties(req.body.properties, sourceColumns, { partial: true });
    nextProperties = { ...nextProperties, ...patch };
  }
  if (Object.hasOwn(req.body, 'name')) {
    fields.push('name = ?');
    values.push(req.body.name);
  }
  let nextDetailBlocks;
  if (Object.hasOwn(req.body, 'detail_blocks')) {
    nextDetailBlocks = validateDetailBlocks(req.body.detail_blocks, featureId);
    fields.push('detail_blocks_json = ?');
    values.push(nextDetailBlocks == null ? null : JSON.stringify(nextDetailBlocks));
    if (nextDetailBlocks !== null) {
      fields.push('description = ?');
      values.push(detailDescription(nextDetailBlocks));
    } else if (Object.hasOwn(req.body, 'description')) {
      fields.push('description = ?');
      values.push(validateFeatureDescription(req.body.description));
    }
  } else if (Object.hasOwn(req.body, 'description')) {
    const description = validateFeatureDescription(req.body.description);
    nextDetailBlocks = updateDetailDescription(feature.detail_blocks_json, description);
    fields.push('description = ?');
    values.push(description);
    if (nextDetailBlocks !== null) {
      fields.push('detail_blocks_json = ?');
      values.push(JSON.stringify(nextDetailBlocks));
    }
  }
  if (Object.hasOwn(req.body, 'geometry')) {
    fields.push('geometry_json = ?', 'type = ?');
    values.push(JSON.stringify(req.body.geometry), req.body.geometry.type);
  }
  if (Object.hasOwn(req.body, 'style')) {
    fields.push('style_json = ?');
    values.push(JSON.stringify(req.body.style || {}));
  }
  let movedToLayerId = feature.layer_id;
  if (Object.hasOwn(req.body, 'layerId')) {
    const targetLayerId = id(req.body.layerId);
    const target = db.prepare('SELECT id, kind FROM layers WHERE id = ? AND map_id = ?').get(targetLayerId, feature.map_id);
    if (!target) return res.status(400).json({ error: '目标图层必须属于当前地图' });
    if (targetLayerId !== feature.layer_id && (target.kind === 'directions' || feature.layer_kind === 'directions')) {
      return res.status(400).json({ error: '路线图层不能搬入或搬出普通要素，请通过路线规划编辑' });
    }
    fields.push('layer_id = ?');
    values.push(targetLayerId);
    movedToLayerId = targetLayerId;
    if (targetLayerId !== feature.layer_id) {
      fields.push('position = ?');
      values.push(Number(db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS position FROM features WHERE layer_id = ?').get(targetLayerId).position));
    }
  }
  if (Object.hasOwn(req.body, 'properties') || movedToLayerId !== feature.layer_id) {
    fields.push('properties_json = ?');
    // Cross-layer reconciliation runs inside the transaction below because it
    // may add copied column definitions to the destination layer.
    values.push(null);
  }
  if (fields.length) {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (movedToLayerId !== feature.layer_id) {
        nextProperties = reconcileFeatureCustomData(feature.layer_id, movedToLayerId, nextProperties).properties;
      }
      const propertiesIndex = fields.indexOf('properties_json = ?');
      if (propertiesIndex >= 0) values[propertiesIndex] = JSON.stringify(nextProperties);
      const updatedAt = now();
      fields.push('version = version + 1', 'updated_at = ?');
      values.push(updatedAt, featureId);
      db.prepare(`UPDATE features SET ${fields.join(', ')} WHERE id = ?`).run(...values);
      if (movedToLayerId !== feature.layer_id) {
        const reorder = db.prepare('UPDATE features SET position = ?, updated_at = ?, version = version + 1 WHERE id = ?');
        db.prepare('SELECT id FROM features WHERE layer_id = ? ORDER BY position, id').all(feature.layer_id)
          .forEach((row, position) => reorder.run(position, updatedAt, row.id));
        db.prepare('UPDATE layers SET updated_at = ?, version = version + 1 WHERE id IN (?, ?)')
          .run(updatedAt, feature.layer_id, movedToLayerId);
      }
      db.prepare('UPDATE maps SET updated_at = ?, version = version + 1 WHERE id = ?').run(updatedAt, feature.map_id);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    audit('update', 'feature', featureId, `更新字段 ${fields.slice(0, -2).join(', ')}`);
  }
  const map = getMap(feature.map_id);
  const updated = findFeatureInMap(map, featureId);
  if (movedToLayerId !== feature.layer_id) {
    // A cross-layer move can copy custom column definitions into the target
    // layer, so collaborators need the complete map rather than only the row.
    emitMapOp(feature.map_id, 'map.updated', req.user, { entity: map, version: map.version });
  } else {
    emitMapOp(feature.map_id, 'feature.updated', req.user, { entity: updated, version: updated?.version });
  }
  res.json(map);
});

app.post('/api/features/:featureId/move', (req, res) => {
  const featureId = id(req.params.featureId);
  const feature = db.prepare('SELECT f.*, l.map_id FROM features f JOIN layers l ON l.id = f.layer_id WHERE f.id = ?').get(featureId);
  if (!feature) return notFound(res, '要素不存在');
  if (!assertEditor(req, res, feature.map_id)) return;
  const latest = getMap(feature.map_id);
  if (!assertVersionMatch(req, res, feature.version, findFeatureInMap(latest, featureId))) return;
  const map = moveMapFeature(feature.map_id, featureId, req.body?.layerId, req.body?.index);
  audit('move', 'feature', featureId, `移动到图层 ${req.body.layerId}`);
  emitMapOp(feature.map_id, 'map.updated', req.user, { entity: map, version: map.version });
  res.json(map);
});

app.post('/api/features/:featureId/attachments', requireUser, mediaUpload.array('files', MAX_FILES_PER_UPLOAD), asyncRoute(async (req, res) => {
  const featureId = id(req.params.featureId);
  const files = Array.isArray(req.files) ? req.files : [];
  const feature = db.prepare(`
    SELECT f.id, f.name, l.map_id FROM features f
    JOIN layers l ON l.id = f.layer_id
    WHERE f.id = ?
  `).get(featureId);
  if (!feature) {
    cleanupTemporaryFiles(files);
    return notFound(res, '要素不存在');
  }
  if (!assertEditor(req, res, feature.map_id)) {
    cleanupTemporaryFiles(files);
    return;
  }
  if (!files.length) throw httpError('请选择要上传的图片或视频');
  const prepared = [];
  let transactionStarted = false;
  try {
    const { placeInDetails } = req.body;
    if (placeInDetails !== undefined && !['true', 'false'].includes(placeInDetails)) {
      throw httpError('placeInDetails 必须为布尔值');
    }
    for (const file of files) {
      const detected = await fileTypeFromFile(file.path);
      if (!detected || !supportedMediaTypes.has(detected.mime)) {
        throw httpError('文件内容不是受支持的图片或视频格式', 415);
      }
      const kind = detected.mime.startsWith('image/') ? 'image' : 'video';
      const maxBytes = kind === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
      if (file.size > maxBytes) {
        const maxMb = Math.round(maxBytes / 1024 / 1024);
        throw httpError(`${kind === 'image' ? '图片' : '视频'}不能超过 ${maxMb} MB`, 413);
      }
      const extension = String(detected.ext).toLowerCase().replace(/[^a-z0-9]/g, '');
      const storedName = `${crypto.randomUUID()}.${extension}`;
      prepared.push({
        file,
        kind,
        storedName,
        destination: path.join(uploadsDir, storedName),
        mimeType: detected.mime,
        originalName: cleanOriginalName(file.originalname),
        moved: false,
      });
    }

    // File inspection yields. Read permissions, content and capacity again under the write lock.
    db.exec('BEGIN IMMEDIATE');
    transactionStarted = true;
    const current = db.prepare(`
      SELECT f.detail_blocks_json FROM features f
      JOIN layers l ON l.id = f.layer_id JOIN maps m ON m.id = l.map_id
      WHERE f.id = ? AND m.id = ? AND m.deleted_at IS NULL
    `).get(featureId, feature.map_id);
    if (!current) throw httpError('地图或要素不存在', 404);
    if (!canEditMap(req.user, feature.map_id)) throw httpError('无权修改该地图', 403);
    const existingCount = db.prepare('SELECT COUNT(*) AS count FROM attachments WHERE feature_id = ?').get(featureId).count;
    if (existingCount + prepared.length > MAX_ATTACHMENTS_PER_FEATURE) {
      throw httpError(`每个地点最多保存 ${MAX_ATTACHMENTS_PER_FEATURE} 个附件`, 409);
    }
    const imageCount = prepared.filter((item) => item.kind === 'image').length;
    const detailBlocks = placeInDetails === 'true' && imageCount && current.detail_blocks_json != null
      ? JSON.parse(current.detail_blocks_json) : null;
    if (detailBlocks && detailBlocks.length + imageCount > MAX_DETAIL_BLOCKS) {
      throw httpError(`图文详情不能超过 ${MAX_DETAIL_BLOCKS} 个内容块`, 409);
    }
    const insert = db.prepare(`
      INSERT INTO attachments (feature_id, kind, original_name, stored_name, mime_type, size_bytes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of prepared) {
      renameSync(item.file.path, item.destination);
      item.moved = true;
      const result = insert.run(featureId, item.kind, item.originalName, item.storedName, item.mimeType, item.file.size, now());
      if (detailBlocks && item.kind === 'image') {
        detailBlocks.push({
          id: crypto.randomUUID(),
          type: 'images',
          images: [{ attachmentId: Number(result.lastInsertRowid), caption: '' }],
        });
      }
    }
    db.prepare('UPDATE maps SET updated_at = ?, version = version + 1 WHERE id = ?').run(now(), feature.map_id);
    db.prepare('UPDATE features SET detail_blocks_json = ?, version = version + 1, updated_at = ? WHERE id = ?')
      .run(detailBlocks ? JSON.stringify(detailBlocks) : current.detail_blocks_json, now(), featureId);
    audit('upload', 'feature', featureId, `上传 ${prepared.length} 个图片/视频附件`);
    db.exec('COMMIT');
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) db.exec('ROLLBACK');
    for (const item of prepared) {
      if (item.moved) safeUnlink(item.destination);
    }
    cleanupTemporaryFiles(files);
    throw error;
  }

  const map = getMap(feature.map_id);
  const updated = findFeatureInMap(map, featureId);
  emitMapOp(feature.map_id, 'attachment.created', req.user, { entity: updated, version: updated?.version });
  res.status(201).json(map);
}));

app.delete('/api/attachments/:attachmentId', (req, res) => {
  const attachmentId = id(req.params.attachmentId);
  const attachment = db.prepare(`
    SELECT a.*, f.name AS feature_name, l.map_id FROM attachments a
    JOIN features f ON f.id = a.feature_id
    JOIN layers l ON l.id = f.layer_id
    WHERE a.id = ?
  `).get(attachmentId);
  if (!attachment) return notFound(res, '附件不存在');
  if (!assertEditor(req, res, attachment.map_id)) return;
  const feature = db.prepare('SELECT detail_blocks_json FROM features WHERE id = ?').get(attachment.feature_id);
  const detailBlocks = removeAttachmentFromDetailBlocks(feature?.detail_blocks_json, attachmentId);
  const updatedAt = now();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM attachments WHERE id = ?').run(attachmentId);
    db.prepare('UPDATE maps SET updated_at = ?, version = version + 1 WHERE id = ?').run(updatedAt, attachment.map_id);
    db.prepare('UPDATE features SET detail_blocks_json = ?, version = version + 1, updated_at = ? WHERE id = ?')
      .run(detailBlocks == null ? null : JSON.stringify(detailBlocks), updatedAt, attachment.feature_id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  audit('delete', 'attachment', attachmentId, `从“${attachment.feature_name}”删除附件`);
  deleteStoredFiles([attachment]);
  const map = getMap(attachment.map_id);
  const updated = findFeatureInMap(map, attachment.feature_id);
  emitMapOp(attachment.map_id, 'attachment.deleted', req.user, {
    entity: updated,
    entityId: attachmentId,
    version: updated?.version,
  });
  res.json(map);
});

app.delete('/api/features/:featureId', (req, res) => {
  const featureId = id(req.params.featureId);
  const feature = db.prepare(`
    SELECT f.*, l.map_id, l.kind AS layer_kind FROM features f JOIN layers l ON l.id = f.layer_id WHERE f.id = ?
  `).get(featureId);
  if (!feature) return notFound(res, '要素不存在');
  if (!assertEditor(req, res, feature.map_id)) return;
  const attachments = db.prepare('SELECT stored_name FROM attachments WHERE feature_id = ?').all(featureId);
  if (feature.layer_kind === 'directions') {
    const layerCount = Number(db.prepare('SELECT COUNT(*) AS count FROM layers WHERE map_id = ?').get(feature.map_id).count);
    if (layerCount <= 1) return res.status(409).json({ error: '每张地图至少保留一个图层' });
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM layers WHERE id = ?').run(feature.layer_id);
      db.prepare('UPDATE maps SET updated_at = ?, version = version + 1 WHERE id = ?').run(now(), feature.map_id);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } else {
    db.prepare('DELETE FROM features WHERE id = ?').run(featureId);
    db.prepare('UPDATE maps SET updated_at = ?, version = version + 1 WHERE id = ?').run(now(), feature.map_id);
  }
  deleteStoredFiles(attachments);
  audit('delete', 'feature', featureId, `删除“${feature.name}”`);
  if (feature.layer_kind === 'directions') {
    const map = getMap(feature.map_id);
    emitMapOp(feature.map_id, 'map.updated', req.user, { entity: map, version: map.version });
  } else emitMapOp(feature.map_id, 'feature.deleted', req.user, { entityId: featureId });
  if (req.body?.expectedFingerprint !== undefined) return res.json(getMap(feature.map_id));
  res.status(204).end();
});

app.post('/api/maps/:mapId/share', (req, res) => {
  const mapId = id(req.params.mapId);
  if (!getMap(mapId)) return notFound(res, '地图不存在');
  if (!assertEditor(req, res, mapId)) return;
  const access = req.body.access === 'edit' ? 'edit' : 'view';
  let share = db.prepare('SELECT * FROM shares WHERE map_id = ? AND access = ?').get(mapId, access);
  if (!share) {
    const token = crypto.randomBytes(12).toString('base64url');
    const result = db.prepare('INSERT INTO shares (map_id, token, access, created_at) VALUES (?, ?, ?, ?)').run(mapId, token, access, now());
    share = db.prepare('SELECT * FROM shares WHERE id = ?').get(result.lastInsertRowid);
    audit('share', 'map', mapId, `创建 ${access} 分享链接`);
  }
  db.prepare("UPDATE maps SET visibility = 'link', updated_at = ? WHERE id = ?").run(now(), mapId);
  res.json(share);
});

app.get('/api/public/:token', (req, res) => {
  const map = getPublicMap(req.params.token);
  return map ? res.json(map) : notFound(res, '分享链接无效');
});

app.use('/api/admin', (req, res, next) => {
  // 1) 已登录的数据管理员直接放行。
  if (req.user?.role === 'admin') return next();
  // 2) 引导/应急：通过环境变量口令放行（仅限非默认口令，避免公网误开放）。
  if (!publicPreview && ADMIN_KEY !== 'omm-admin-2026' && req.get('x-admin-key') === ADMIN_KEY) return next();
  if (!req.user) return res.status(401).json({ error: '请先登录数据管理员账号' });
  return res.status(403).json({ error: '需要数据管理员权限' });
});

app.get('/api/admin/stats', (req, res) => res.json(adminStats()));
app.get('/api/admin/projects', (req, res) => res.json(listProjects()));
app.get('/api/admin/maps', (req, res) => res.json(listMaps()));
app.get('/api/admin/layers', (req, res) => res.json(db.prepare(`
  SELECT l.*, m.name AS map_name, m.project_id, p.name AS project_name,
    (SELECT COUNT(*) FROM features f WHERE f.layer_id = l.id) AS feature_count
  FROM layers l
  JOIN maps m ON m.id = l.map_id
  LEFT JOIN projects p ON p.id = m.project_id
  WHERE m.deleted_at IS NULL
  ORDER BY l.updated_at DESC
`).all()));
app.get('/api/admin/features', (req, res) => res.json(db.prepare(`
  SELECT f.id, f.name, f.type, f.description, f.geometry_json, f.style_json, f.created_at, f.updated_at,
    l.name AS layer_name, l.id AS layer_id, m.name AS map_name, m.id AS map_id, m.project_id, p.name AS project_name,
    (SELECT COUNT(*) FROM attachments a WHERE a.feature_id = f.id) AS attachment_count
  FROM features f
  JOIN layers l ON l.id = f.layer_id
  JOIN maps m ON m.id = l.map_id
  LEFT JOIN projects p ON p.id = m.project_id
  WHERE m.deleted_at IS NULL
  ORDER BY f.updated_at DESC
`).all()));
app.get('/api/admin/attachments', (req, res) => res.json(db.prepare(`
  SELECT a.id, a.kind, a.original_name, a.mime_type, a.size_bytes, a.created_at,
    f.id AS feature_id, f.name AS feature_name, l.name AS layer_name, m.id AS map_id, m.name AS map_name
  FROM attachments a
  JOIN features f ON f.id = a.feature_id
  JOIN layers l ON l.id = f.layer_id
  JOIN maps m ON m.id = l.map_id
  WHERE m.deleted_at IS NULL
  ORDER BY a.created_at DESC
`).all()));
app.get('/api/admin/imports', (req, res) => res.json(db.prepare(`
  SELECT i.*, m.name AS map_name, l.name AS layer_name FROM import_jobs i
  JOIN maps m ON m.id = i.map_id LEFT JOIN layers l ON l.id = i.layer_id
  WHERE m.deleted_at IS NULL ORDER BY i.created_at DESC
`).all()));
app.get('/api/admin/audit', (req, res) => res.json(db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 250').all()));
app.get('/api/admin/users', (req, res) => res.json(db.prepare(`
  SELECT u.*,
    (SELECT COUNT(*) FROM project_members pm WHERE pm.user_id = u.id) AS project_count,
    (SELECT COUNT(*) FROM maps m JOIN projects p ON p.id = m.project_id WHERE p.owner_user_id = u.id AND m.deleted_at IS NULL) AS map_count
  FROM users u ORDER BY u.created_at DESC
`).all()));

app.post('/api/admin/projects', (req, res) => {
  const created = now();
  const name = String(req.body.name || '未命名项目').trim().slice(0, 120) || '未命名项目';
  const ownerUserId = id(req.body.ownerUserId ?? req.body.owner_user_id);
  const owner = ownerUserId ? db.prepare('SELECT id FROM users WHERE id = ?').get(ownerUserId) : null;
  const result = db.prepare(`
    INSERT INTO projects (name, description, owner_user_id, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(name, String(req.body.description || ''), owner?.id || null, req.body.status === 'archived' ? 'archived' : 'active', created, created);
  const projectId = Number(result.lastInsertRowid);
  if (owner?.id) {
    db.prepare(`INSERT INTO project_members (project_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)`)
      .run(projectId, owner.id, created);
  }
  audit('create', 'project', projectId, `创建项目“${name}”`);
  res.status(201).json(listProjects());
});

app.patch('/api/admin/projects/:projectId', (req, res) => {
  const projectId = id(req.params.projectId);
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) return notFound(res, '项目不存在');
  const name = Object.hasOwn(req.body, 'name') ? String(req.body.name || '').trim().slice(0, 120) || project.name : project.name;
  const description = Object.hasOwn(req.body, 'description') ? String(req.body.description || '') : project.description;
  const status = req.body.status === 'archived' ? 'archived' : req.body.status === 'active' ? 'active' : project.status;
  const ownerUserId = Object.hasOwn(req.body, 'ownerUserId')
    ? (db.prepare('SELECT id FROM users WHERE id = ?').get(id(req.body.ownerUserId))?.id || null)
    : project.owner_user_id;
  db.prepare('UPDATE projects SET name = ?, description = ?, status = ?, owner_user_id = ?, updated_at = ? WHERE id = ?')
    .run(name, description, status, ownerUserId, now(), projectId);
  if (ownerUserId) {
    db.prepare(`INSERT INTO project_members (project_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)
      ON CONFLICT(project_id, user_id) DO UPDATE SET role = 'owner'`).run(projectId, ownerUserId, now());
  }
  audit('update', 'project', projectId, `更新项目“${name}”`);
  return res.json(listProjects());
});

app.post('/api/admin/users', (req, res) => {
  const created = now();
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!email) return res.status(400).json({ error: '请输入邮箱' });
  const name = String(req.body.name || '新用户').trim().slice(0, 60) || '新用户';
  const role = normalizeGlobalRole(req.body.role);
  const status = req.body.status === 'disabled' ? 'disabled' : 'active';
  const password = String(req.body.password || '');
  const passwordHash = password ? hashPassword(password) : null;
  try {
    const result = db.prepare(`
      INSERT INTO users (name, display_name, email, role, status, password_hash, created_at, last_seen)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(name, name, email, role, status, passwordHash, created, created);
    audit('create', 'user', result.lastInsertRowid, `创建用户 ${email}`);
  } catch (error) {
    if (String(error.message || '').includes('UNIQUE')) {
      return res.status(409).json({ error: '该邮箱已存在' });
    }
    throw error;
  }
  res.status(201).json(db.prepare('SELECT * FROM users ORDER BY created_at DESC').all());
});

app.patch('/api/admin/users/:userId', (req, res) => {
  const userId = id(req.params.userId);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) return notFound(res, '用户不存在');
  const role = Object.hasOwn(req.body, 'role') ? normalizeGlobalRole(req.body.role) : user.role;
  const status = req.body.status || user.status;
  db.prepare('UPDATE users SET role = ?, status = ?, last_seen = ? WHERE id = ?').run(role, status, now(), userId);
  audit('update', 'user', userId, `role=${role}, status=${status}`);
  res.json(db.prepare('SELECT * FROM users ORDER BY created_at DESC').all());
});

app.get('/api/admin/backup', (req, res) => {
  res.setHeader('Content-Disposition', `attachment; filename="open-my-map-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json({ exportedAt: now(), version: 2, data: backupData() });
});

app.delete('/api/admin/imports/:importId', (req, res) => {
  const importId = id(req.params.importId);
  db.prepare('DELETE FROM import_jobs WHERE id = ?').run(importId);
  audit('delete', 'import', importId, '删除导入记录');
  res.status(204).end();
});

if (existsSync(dist)) {
  // Revalidate the HTML shell after rebuilds so it never pins an old bundle.
  app.use(express.static(dist, {
    maxAge: '1h',
    setHeaders(res, file) {
      if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    },
  }));
  const pages = publicPreview
    ? /^\/(?:admin|login|forgot-password|reset-password|me|maps\/\d+|view\/[\w-]+)?\/?$/
    : /.*/;
  app.get(pages, (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(dist, 'index.html'));
  });
}

app.use((error, req, res, next) => {
  console.error(error);
  cleanupTemporaryFiles([...(Array.isArray(req.files) ? req.files : []), req.file].filter(Boolean));
  const isSizeLimit = error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE';
  const isFileCountLimit = error instanceof multer.MulterError && error.code === 'LIMIT_FILE_COUNT';
  const status = isSizeLimit ? 413 : Number(error.status) || 400;
  const message = isSizeLimit
    ? `单个视频不能超过 ${Math.round(MAX_VIDEO_BYTES / 1024 / 1024)} MB`
    : isFileCountLimit
      ? `每次最多上传 ${MAX_FILES_PER_UPLOAD} 个文件`
      : error.message || '请求处理失败';
  res.status(status).json({
    error: message,
    ...(error.code ? { code: error.code } : {}),
    ...(error.conflict ? { conflict: true } : {}),
    ...(error.latest ? { latest: error.latest } : {}),
    ...(error.currentVersion !== undefined ? { currentVersion: error.currentVersion } : {}),
    ...(error.currentFingerprint ? { currentFingerprint: error.currentFingerprint } : {}),
  });
});

const server = http.createServer(app);
attachRealtime(server);
server.listen(port, host, () => {
  console.log(`Open My Map server listening on http://${host}:${server.address().port}`);
});
