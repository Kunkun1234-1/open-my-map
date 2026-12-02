import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeBaseMapFeatures } from '../shared/base-map.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(here, '../data');
mkdirSync(dataDir, { recursive: true });

export const dbPath = process.env.DB_PATH || path.join(dataDir, 'open-my-map.sqlite');
export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS maps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    owner TEXT NOT NULL DEFAULT '地图管理员',
    visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'link', 'public')),
    base_map TEXT NOT NULL DEFAULT 'standard',
    base_map_features_json TEXT,
    center_lat REAL NOT NULL DEFAULT 31.2304,
    center_lng REAL NOT NULL DEFAULT 121.4737,
    zoom INTEGER NOT NULL DEFAULT 12,
    story_order_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS layers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    map_id INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'features' CHECK (kind IN ('features', 'directions')),
    visible INTEGER NOT NULL DEFAULT 1,
    position INTEGER NOT NULL DEFAULT 0,
    style_json TEXT NOT NULL DEFAULT '{}',
    columns_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS features (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    layer_id INTEGER NOT NULL REFERENCES layers(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('Point', 'LineString', 'Polygon')),
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    geometry_json TEXT NOT NULL,
    style_json TEXT NOT NULL DEFAULT '{}',
    properties_json TEXT NOT NULL DEFAULT '{}',
    detail_blocks_json TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feature_id INTEGER NOT NULL REFERENCES features(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('image', 'video')),
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL UNIQUE,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL UNIQUE,
    organization TEXT NOT NULL DEFAULT '',
    research_interests TEXT NOT NULL DEFAULT '',
    avatar_url TEXT NOT NULL DEFAULT '',
    avatar_stored_name TEXT,
    home_background_stored_name TEXT,
    home_slides_json TEXT NOT NULL DEFAULT '[]',
    home_hero_titles TEXT NOT NULL DEFAULT '[]',
    wx_unionid TEXT,
    role TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('admin', 'editor')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
    created_at TEXT NOT NULL,
    last_seen TEXT NOT NULL
  );

  -- 微信登录账号绑定。一个本地用户可绑定多个微信主体（开放平台扫码、公众号网页授权）。
  CREATE TABLE IF NOT EXISTS wechat_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    openid TEXT NOT NULL,
    unionid TEXT,
    platform TEXT NOT NULL DEFAULT 'open' CHECK (platform IN ('open', 'mp')),
    nickname TEXT NOT NULL DEFAULT '',
    avatar_url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    last_login_at TEXT,
    UNIQUE(platform, openid)
  );

  -- 登录会话。token 通过 Authorization: Bearer 携带。
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    ip TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT ''
  );

  -- 密码找回令牌只保存摘要。原始令牌仅出现在一次性的邮件链接中。
  CREATE TABLE IF NOT EXISTS password_reset_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT
  );

  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS project_members (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('owner', 'editor', 'viewer')),
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS shares (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    map_id INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    access TEXT NOT NULL DEFAULT 'view' CHECK (access IN ('view', 'edit')),
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS map_favorites (
    map_id INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (map_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS import_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    map_id INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
    layer_id INTEGER REFERENCES layers(id) ON DELETE SET NULL,
    file_name TEXT NOT NULL,
    format TEXT NOT NULL,
    row_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'completed',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS content_checkpoints (
    token TEXT PRIMARY KEY,
    map_id INTEGER NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    snapshot_json TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_checkpoints_user_map ON content_checkpoints(user_id, map_id, created_at);

  CREATE INDEX IF NOT EXISTS idx_layers_map_id ON layers(map_id);
  CREATE INDEX IF NOT EXISTS idx_features_layer_id ON features(layer_id);
  CREATE INDEX IF NOT EXISTS idx_attachments_feature_id ON attachments(feature_id);
  CREATE INDEX IF NOT EXISTS idx_imports_map_id ON import_jobs(map_id);
  CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_project_members_user_id ON project_members(user_id);
  CREATE INDEX IF NOT EXISTS idx_wechat_unionid ON wechat_accounts(unionid);
  CREATE INDEX IF NOT EXISTS idx_wechat_user_id ON wechat_accounts(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
  CREATE INDEX IF NOT EXISTS idx_password_reset_user ON password_reset_tokens(user_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_password_reset_expires ON password_reset_tokens(expires_at);
  CREATE INDEX IF NOT EXISTS idx_map_favorites_user_id ON map_favorites(user_id);
`);

// 旧库迁移：为 users 补充新列（CREATE TABLE IF NOT EXISTS 不会改动已存在的表）。
const userColumns = db.prepare('PRAGMA table_info(users)').all();
const addUserColumn = (name, def) => {
  if (!userColumns.some((column) => column.name === name)) {
    db.exec(`ALTER TABLE users ADD COLUMN ${name} ${def}`);
  }
};
addUserColumn('display_name', "TEXT NOT NULL DEFAULT ''");
addUserColumn('organization', "TEXT NOT NULL DEFAULT ''");
addUserColumn('research_interests', "TEXT NOT NULL DEFAULT ''");
addUserColumn('avatar_url', "TEXT NOT NULL DEFAULT ''");
addUserColumn('avatar_stored_name', 'TEXT');
addUserColumn('home_background_stored_name', 'TEXT');
addUserColumn('home_slides_json', "TEXT NOT NULL DEFAULT '[]'");
addUserColumn('home_hero_titles', "TEXT NOT NULL DEFAULT '[]'");
addUserColumn('wx_unionid', 'TEXT');
addUserColumn('password_hash', 'TEXT');

const mapColumns = db.prepare('PRAGMA table_info(maps)').all();
if (!mapColumns.some((column) => column.name === 'project_id')) {
  db.exec('ALTER TABLE maps ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL');
}
if (!mapColumns.some((column) => column.name === 'created_by_user_id')) {
  db.exec('ALTER TABLE maps ADD COLUMN created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL');
}
if (!mapColumns.some((column) => column.name === 'deleted_at')) {
  db.exec('ALTER TABLE maps ADD COLUMN deleted_at TEXT');
}
if (!mapColumns.some((column) => column.name === 'base_map_features_json')) {
  db.exec('ALTER TABLE maps ADD COLUMN base_map_features_json TEXT');
}
const migrateStoryOrder = !mapColumns.some((column) => column.name === 'story_order_json');
if (migrateStoryOrder) {
  db.exec("ALTER TABLE maps ADD COLUMN story_order_json TEXT NOT NULL DEFAULT '[]'");
  // Older checkpoints were fingerprinted without story order and cannot safely
  // participate in the new optimistic-concurrency contract.
  db.prepare('DELETE FROM content_checkpoints').run();
}
db.exec('CREATE INDEX IF NOT EXISTS idx_maps_project_id ON maps(project_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_maps_created_by ON maps(created_by_user_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_maps_deleted_at ON maps(deleted_at)');

function ensureVersionColumn(table) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((column) => column.name === 'version')) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN version INTEGER NOT NULL DEFAULT 1`);
  }
}
ensureVersionColumn('maps');
ensureVersionColumn('layers');
ensureVersionColumn('features');
ensureVersionColumn('projects');

const layerColumns = db.prepare('PRAGMA table_info(layers)').all();
const migrateLayerKinds = !layerColumns.some((column) => column.name === 'kind');
if (migrateLayerKinds) {
  db.exec("ALTER TABLE layers ADD COLUMN kind TEXT NOT NULL DEFAULT 'features' CHECK (kind IN ('features', 'directions'))");
  // Old checkpoints predate layer types and must not restore an ambiguous kind.
  db.prepare('DELETE FROM content_checkpoints').run();
}
if (!layerColumns.some((column) => column.name === 'columns_json')) {
  db.exec("ALTER TABLE layers ADD COLUMN columns_json TEXT NOT NULL DEFAULT '[]'");
}

const featureColumns = db.prepare('PRAGMA table_info(features)').all();
if (!featureColumns.some((column) => column.name === 'properties_json')) {
  db.exec("ALTER TABLE features ADD COLUMN properties_json TEXT NOT NULL DEFAULT '{}'");
}
if (!featureColumns.some((column) => column.name === 'detail_blocks_json')) {
  db.exec('ALTER TABLE features ADD COLUMN detail_blocks_json TEXT');
}
if (!featureColumns.some((column) => column.name === 'position')) {
  db.exec(`
    ALTER TABLE features ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
    WITH ordered AS (
      SELECT id, ROW_NUMBER() OVER (PARTITION BY layer_id ORDER BY id) - 1 AS position FROM features
    )
    UPDATE features SET position = (SELECT position FROM ordered WHERE ordered.id = features.id);
  `);
}
db.exec('CREATE INDEX IF NOT EXISTS idx_features_layer_position ON features(layer_id, position, id)');

const addCoverColumn = (table) => {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((column) => column.name === 'cover_stored_name')) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN cover_stored_name TEXT`);
  }
};
addCoverColumn('projects');
addCoverColumn('maps');

// 全局账户仅保留 admin / editor；历史 viewer 迁移为普通用户。
db.prepare("UPDATE users SET role = 'editor' WHERE role = 'viewer'").run();

const iso = () => new Date().toISOString();
const parseJson = (value, fallback = {}) => {
  try {
    return JSON.parse(value || '');
  } catch {
    return fallback;
  }
};

function serializeBaseMapFeatures(map) {
  const raw = map.base_map_features_json == null
    ? null
    : parseJson(map.base_map_features_json, null);
  map.base_map_features = normalizeBaseMapFeatures(raw);
  delete map.base_map_features_json;
  return map;
}

function featureDescription(feature, detailBlocks) {
  if (!Array.isArray(detailBlocks)) return feature.description;
  return detailBlocks.find((block) => block?.type === 'text')?.text || '';
}

const LEGACY_HOME_SLIDE_IDS = ['legacy-0', 'legacy-1', 'legacy-2'];

function normalizeStoredHomeSlides(row) {
  const stored = parseJson(row?.home_slides_json, []);
  if (Array.isArray(stored) && stored.length) {
    const seen = new Set();
    const slides = [];
    for (const slide of stored) {
      const id = typeof slide?.id === 'string' ? slide.id : '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      slides.push({
        id,
        title: typeof slide.title === 'string' ? slide.title : '',
        backgroundStoredName:
          typeof slide.backgroundStoredName === 'string' && slide.backgroundStoredName
            ? slide.backgroundStoredName
            : null,
      });
    }
    if (slides.length) return slides;
  }
  const legacyTitles = parseJson(row?.home_hero_titles, []);
  const legacyBackground = row?.home_background_stored_name || null;
  return LEGACY_HOME_SLIDE_IDS.map((id, index) => ({
    id,
    title:
      Array.isArray(legacyTitles) && typeof legacyTitles[index] === 'string'
        ? legacyTitles[index]
        : '',
    backgroundStoredName: legacyBackground,
  }));
}

function legacyHomeAppearance(slides) {
  return {
    titles: Array.from({ length: 3 }, (_, index) => slides[index]?.title || ''),
    backgroundStoredName: slides[0]?.backgroundStoredName || null,
  };
}

function persistHomeSlides(userId, slides, { touch = true } = {}) {
  const legacy = legacyHomeAppearance(slides);
  const values = [
    JSON.stringify(slides),
    JSON.stringify(legacy.titles),
    legacy.backgroundStoredName,
  ];
  if (touch) {
    db.prepare(`
      UPDATE users
      SET home_slides_json = ?, home_hero_titles = ?, home_background_stored_name = ?, last_seen = ?
      WHERE id = ?
    `).run(...values, iso(), userId);
  } else {
    db.prepare(`
      UPDATE users
      SET home_slides_json = ?, home_hero_titles = ?, home_background_stored_name = ?
      WHERE id = ?
    `).run(...values, userId);
  }
}

// Older accounts used one image for all three fixed hero slides. Persist the
// derived records once so their stable IDs survive future reordering.
for (const row of db.prepare(`
  SELECT id, home_background_stored_name, home_slides_json, home_hero_titles
  FROM users
`).all()) {
  const stored = parseJson(row.home_slides_json, []);
  if (!Array.isArray(stored) || stored.length === 0) {
    persistHomeSlides(row.id, normalizeStoredHomeSlides(row), { touch: false });
  }
}

// 演示账号初始密码哈希（admin123）。正式环境应由管理员自行修改。
export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !password) return false;
  const [algo, saltB64, hashB64] = String(stored).split('$');
  if (algo !== 'scrypt' || !saltB64 || !hashB64) return false;
  const salt = Buffer.from(saltB64, 'base64url');
  const expected = Buffer.from(hashB64, 'base64url');
  const actual = crypto.scryptSync(String(password), salt, expected.length);
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function audit(action, entityType, entityId, details = '') {
  db.prepare(`
    INSERT INTO audit_logs (action, entity_type, entity_id, details, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(action, entityType, String(entityId), details, iso());
}

function seed() {
  const mapCount = Number(db.prepare('SELECT COUNT(*) AS count FROM maps').get().count);
  if (mapCount > 0) return;

  const created = iso();
  const mapResult = db.prepare(`
    INSERT INTO maps (name, description, owner, visibility, base_map, center_lat, center_lng, zoom, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run('上海周末地图', '收藏适合周末散步、拍照与喝咖啡的地点。', '地图管理员', 'link', 'standard', 31.2378, 121.4923, 13, created, created);
  const mapId = Number(mapResult.lastInsertRowid);

  const layerInsert = db.prepare(`
    INSERT INTO layers (map_id, name, visible, position, style_json, created_at, updated_at)
    VALUES (?, ?, 1, ?, ?, ?, ?)
  `);
  const placesId = Number(layerInsert.run(mapId, '周末地点', 0, JSON.stringify({ color: '#1a73e8' }), created, created).lastInsertRowid);
  const routesId = Number(layerInsert.run(mapId, '散步路线与区域', 1, JSON.stringify({ color: '#00897b' }), created, created).lastInsertRowid);

  const featureInsert = db.prepare(`
    INSERT INTO features (layer_id, type, name, description, geometry_json, style_json, position, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const features = [
    [placesId, 'Point', '外滩观景平台', '傍晚看浦江与陆家嘴灯光。', { type: 'Point', coordinates: [121.4906, 31.2403] }, { color: '#1a73e8', icon: 'camera' }],
    [placesId, 'Point', '武康大楼', '城市漫步与建筑摄影地标。', { type: 'Point', coordinates: [121.4388, 31.2078] }, { color: '#8e24aa', icon: 'place' }],
    [placesId, 'Point', '新天地', '石库门街区、餐厅与咖啡馆。', { type: 'Point', coordinates: [121.4752, 31.2190] }, { color: '#f4511e', icon: 'food' }],
    [placesId, 'Point', '苏州河梦清园', '适合骑行与河畔散步。', { type: 'Point', coordinates: [121.4537, 31.2528] }, { color: '#00897b', icon: 'park' }],
    [routesId, 'LineString', '外滩滨江散步线', '从外白渡桥沿中山东一路向南。', { type: 'LineString', coordinates: [[121.4893, 31.2493], [121.4903, 31.2449], [121.4906, 31.2403], [121.4915, 31.2358], [121.4932, 31.2295]] }, { color: '#e85d4a', weight: 5 }],
    [routesId, 'Polygon', '北外滩周末活动区', '滨江公共空间与活动范围。', { type: 'Polygon', coordinates: [[[121.4933, 31.2528], [121.5016, 31.2510], [121.5055, 31.2456], [121.4990, 31.2421], [121.4933, 31.2528]]] }, { color: '#009688', fillColor: '#4db6ac', fillOpacity: 0.28, weight: 3 }],
  ];
  for (const feature of features) {
    const position = Number(db.prepare('SELECT COUNT(*) AS count FROM features WHERE layer_id = ?').get(feature[0]).count);
    featureInsert.run(feature[0], feature[1], feature[2], feature[3], JSON.stringify(feature[4]), JSON.stringify(feature[5]), position, created, created);
  }

  const demoHash = hashPassword('admin123');
  const userInsert = db.prepare(`
    INSERT INTO users (name, display_name, email, role, status, password_hash, created_at, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  userInsert.run('地图管理员', '地图管理员', 'admin@openmymap.local', 'admin', 'active', demoHash, created, created);
  userInsert.run('内容编辑', '内容编辑', 'editor@openmymap.local', 'editor', 'active', demoHash, created, created);

  db.prepare(`
    INSERT INTO import_jobs (map_id, layer_id, file_name, format, row_count, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(mapId, placesId, 'shanghai-weekend.csv', 'CSV', 4, 'completed', created);

  audit('seed', 'database', 'initial', '创建演示地图、图层、要素与用户');
}


// 已有库若缺少演示账号密码，补上 admin123，便于本地登录。
function ensureDemoPasswords() {
  const rows = db.prepare(`
    SELECT id FROM users
    WHERE email IN ('admin@openmymap.local', 'editor@openmymap.local')
      AND (password_hash IS NULL OR password_hash = '')
  `).all();
  if (!rows.length) return;
  const hash = hashPassword('admin123');
  const update = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?');
  for (const row of rows) update.run(hash, row.id);
}

function ensureProjects() {
  const created = iso();
  let project = db.prepare('SELECT * FROM projects ORDER BY id LIMIT 1').get();
  const owner = db.prepare("SELECT * FROM users ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, id LIMIT 1").get();

  if (!project) {
    const firstMap = db.prepare('SELECT name FROM maps ORDER BY id LIMIT 1').get();
    const projectName = firstMap?.name
      ? `${String(firstMap.name).replace(/地图$/, '') || firstMap.name}项目`
      : '默认项目';
    const result = db.prepare(`
      INSERT INTO projects (name, description, owner_user_id, status, created_at, updated_at)
      VALUES (?, ?, ?, 'active', ?, ?)
    `).run(projectName, '由现有地图自动建立的项目空间。', owner?.id || null, created, created);
    project = db.prepare('SELECT * FROM projects WHERE id = ?').get(Number(result.lastInsertRowid));
  }

  db.prepare('UPDATE maps SET project_id = ? WHERE project_id IS NULL').run(project.id);
  if (project.owner_user_id) {
    db.prepare(`
      INSERT OR IGNORE INTO project_members (project_id, user_id, role, created_at)
      VALUES (?, ?, 'owner', ?)
    `).run(project.id, project.owner_user_id, created);
  }
}

if (process.env.OPEN_MY_MAP_PUBLIC_PREVIEW !== '1') {
  seed();
  ensureDemoPasswords();
  ensureProjects();
}

if (migrateLayerKinds) migrateLegacyDirections();

export function listMaps() {
  return db.prepare(`
    SELECT m.*, p.name AS project_name,
      (SELECT COUNT(*) FROM layers l WHERE l.map_id = m.id) AS layer_count,
      (SELECT COUNT(*) FROM features f JOIN layers l ON l.id = f.layer_id WHERE l.map_id = m.id) AS feature_count
    FROM maps m
    LEFT JOIN projects p ON p.id = m.project_id
    WHERE m.deleted_at IS NULL
    ORDER BY m.updated_at DESC
  `).all().map((map) => {
    const result = {
      ...map,
      cover_url: map.cover_stored_name ? `/api/maps/${map.id}/cover?v=${encodeURIComponent(map.cover_stored_name)}` : null,
    };
    delete result.cover_stored_name;
    return serializeBaseMapFeatures(result);
  });
}

export function getMap(id) {
  const map = db.prepare(`
    SELECT m.*, p.name AS project_name
    FROM maps m LEFT JOIN projects p ON p.id = m.project_id
    WHERE m.id = ? AND m.deleted_at IS NULL
  `).get(id);
  if (!map) return null;
  serializeBaseMapFeatures(map);
  map.story_order = parseJson(map.story_order_json, []);
  if (!Array.isArray(map.story_order)) map.story_order = [];
  const layers = db.prepare('SELECT * FROM layers WHERE map_id = ? ORDER BY position, id').all(id);
  const featureStmt = db.prepare('SELECT * FROM features WHERE layer_id = ? ORDER BY position, id');
  const attachmentRows = db.prepare(`
    SELECT a.* FROM attachments a
    JOIN features f ON f.id = a.feature_id
    JOIN layers l ON l.id = f.layer_id
    WHERE l.map_id = ?
    ORDER BY a.id
  `).all(id);
  const attachmentsByFeature = new Map();
  for (const attachment of attachmentRows) {
    const serialized = {
      id: attachment.id,
      feature_id: attachment.feature_id,
      kind: attachment.kind,
      original_name: attachment.original_name,
      mime_type: attachment.mime_type,
      size_bytes: attachment.size_bytes,
      created_at: attachment.created_at,
      url: `/uploads/${encodeURIComponent(attachment.stored_name)}`,
    };
    const current = attachmentsByFeature.get(attachment.feature_id) || [];
    current.push(serialized);
    attachmentsByFeature.set(attachment.feature_id, current);
  }
  map.layers = layers.map((layer) => ({
    ...layer,
    visible: Boolean(layer.visible),
    style: parseJson(layer.style_json),
    columns: parseJson(layer.columns_json, []),
    features: featureStmt.all(layer.id).map((feature) => {
      const detailBlocks = feature.detail_blocks_json == null ? null : parseJson(feature.detail_blocks_json, null);
      const result = {
        ...feature,
        description: featureDescription(feature, detailBlocks),
        geometry: parseJson(feature.geometry_json),
        style: parseJson(feature.style_json),
        properties: parseJson(feature.properties_json),
        detail_blocks: Array.isArray(detailBlocks) ? detailBlocks : null,
        attachments: attachmentsByFeature.get(feature.id) || [],
      };
      Object.defineProperty(result, '__storedDescription', {
        value: feature.description,
        enumerable: false,
      });
      delete result.detail_blocks_json;
      return result;
    }),
  }));
  map.cover_url = map.cover_stored_name ? `/api/maps/${map.id}/cover?v=${encodeURIComponent(map.cover_stored_name)}` : null;
  delete map.cover_stored_name;
  map.contentFingerprint = mapContentFingerprint(map);
  return map;
}

export function getMapPreview(id) {
  const map = db.prepare(`
    SELECT id, base_map, base_map_features_json, center_lat, center_lng, zoom
    FROM maps
    WHERE id = ?
  `).get(id);
  if (!map) return null;
  serializeBaseMapFeatures(map);

  const layers = db.prepare(`
    SELECT id, visible, style_json
    FROM layers
    WHERE map_id = ?
    ORDER BY position, id
  `).all(id);
  const featureStmt = db.prepare(`
    SELECT id, type, name, geometry_json, style_json
    FROM features
    WHERE layer_id = ?
    ORDER BY position, id
  `);

  return {
    ...map,
    layers: layers.map((layer) => ({
      id: layer.id,
      visible: Boolean(layer.visible),
      style: parseJson(layer.style_json),
      features: featureStmt.all(layer.id).map((feature) => ({
        id: feature.id,
        type: feature.type,
        name: feature.name,
        geometry: parseJson(feature.geometry_json),
        style: parseJson(feature.style_json),
      })),
    })),
  };
}

export function getPublicMap(token) {
  const share = db.prepare('SELECT * FROM shares WHERE token = ?').get(token);
  if (!share) return null;
  const map = getMap(share.map_id);
  return map ? { ...map, shareAccess: share.access, shareToken: token } : null;
}

export function adminStats() {
  const count = (table) => Number(db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count);
  const activeCount = (from) => Number(db.prepare(`SELECT COUNT(*) AS count FROM ${from} WHERE m.deleted_at IS NULL`).get().count);
  const byType = db.prepare(`
    SELECT f.type, COUNT(*) AS count FROM features f
    JOIN layers l ON l.id = f.layer_id JOIN maps m ON m.id = l.map_id
    WHERE m.deleted_at IS NULL GROUP BY f.type
  `).all();
  const byVisibility = db.prepare('SELECT visibility, COUNT(*) AS count FROM maps WHERE deleted_at IS NULL GROUP BY visibility').all();
  return {
    maps: activeCount('maps m'),
    layers: activeCount('layers l JOIN maps m ON m.id = l.map_id'),
    features: activeCount('features f JOIN layers l ON l.id = f.layer_id JOIN maps m ON m.id = l.map_id'),
    attachments: activeCount('attachments a JOIN features f ON f.id = a.feature_id JOIN layers l ON l.id = f.layer_id JOIN maps m ON m.id = l.map_id'),
    users: count('users'),
    projects: count('projects'),
    imports: activeCount('import_jobs i JOIN maps m ON m.id = i.map_id'),
    shares: activeCount('shares s JOIN maps m ON m.id = s.map_id'),
    byType,
    byVisibility,
    dbPath,
  };
}

export function listProjects() {
  return db.prepare(`
    SELECT p.id, p.name, p.description, p.owner_user_id, p.status, p.version, p.created_at,
      p.cover_stored_name,
      MAX(p.updated_at, COALESCE((SELECT MAX(m.updated_at) FROM maps m WHERE m.project_id = p.id AND m.deleted_at IS NULL), p.updated_at)) AS updated_at,
      u.name AS owner_name, u.email AS owner_email,
      (SELECT COUNT(*) FROM maps m WHERE m.project_id = p.id AND m.deleted_at IS NULL) AS map_count,
      (SELECT COUNT(*) FROM maps m WHERE m.project_id = p.id) AS total_map_count,
      (SELECT COUNT(*) FROM layers l JOIN maps m ON m.id = l.map_id WHERE m.project_id = p.id AND m.deleted_at IS NULL) AS layer_count,
      (SELECT COUNT(*) FROM features f JOIN layers l ON l.id = f.layer_id JOIN maps m ON m.id = l.map_id WHERE m.project_id = p.id AND m.deleted_at IS NULL) AS feature_count,
      (SELECT COUNT(*) FROM project_members pm WHERE pm.project_id = p.id) AS member_count
    FROM projects p
    LEFT JOIN users u ON u.id = p.owner_user_id
    ORDER BY p.updated_at DESC, p.id DESC
  `).all().map((project) => {
    const result = {
      ...project,
      cover_url: project.cover_stored_name ? `/api/projects/${project.id}/cover?v=${encodeURIComponent(project.cover_stored_name)}` : null,
    };
    delete result.cover_stored_name;
    return result;
  });
}

export function listLibraryProjects() {
  return listProjects()
    .filter((project) => project.status === 'active')
    .map((project) => ({
      id: project.id,
      name: project.name,
      description: project.description,
      status: project.status,
      version: project.version,
      created_at: project.created_at,
      updated_at: project.updated_at,
      owner_name: project.owner_name,
      cover_url: project.cover_url,
      map_count: project.map_count,
      total_map_count: project.total_map_count,
      layer_count: project.layer_count,
      feature_count: project.feature_count,
      member_count: project.member_count,
    }));
}

export function backupData() {
  const tables = ['projects', 'project_members', 'maps', 'map_favorites', 'layers', 'features', 'attachments', 'users', 'wechat_accounts', 'sessions', 'shares', 'import_jobs', 'audit_logs'];
  return Object.fromEntries(tables.map((table) => [table, db.prepare(`SELECT * FROM ${table}`).all()]));
}

// —— 会话 ——
export function createSession(id, userId, { ip = '', userAgent = '', ttlDays = 30 } = {}) {
  const created = iso();
  const expiresAt = new Date(Date.now() + ttlDays * 86400000).toISOString();
  db.prepare(`
    INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at, ip, user_agent)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, userId, created, expiresAt, created, ip, userAgent);
  return { id, userId, createdAt: created, expiresAt };
}

export function getSessionRow(id) {
  if (!id) return null;
  const row = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
  if (!row) return null;
  if (row.expires_at < iso()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    return null;
  }
  return row;
}

export function touchSession(id) {
  if (!id) return;
  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(iso(), id);
}

export function deleteSession(id) {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(id || '');
}

export function deleteSessionsByUser(userId) {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

export function listSessionsByUser(userId) {
  return db.prepare(`
    SELECT id, user_agent, ip, created_at, last_seen_at, expires_at
    FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC
  `).all(userId);
}

export function publicUser(row) {
  if (!row) return null;
  const storedSlides = normalizeStoredHomeSlides(row);
  const legacy = legacyHomeAppearance(storedSlides);
  const homeSlides = storedSlides.map((slide) => ({
    id: slide.id,
    title: slide.title,
    backgroundUrl: slide.backgroundStoredName
      ? `/api/auth/me/home-background?slide=${encodeURIComponent(slide.id)}&v=${encodeURIComponent(slide.backgroundStoredName)}`
      : '',
  }));
  return {
    id: row.id,
    name: row.name,
    displayName: row.display_name || row.name,
    email: row.email,
    organization: row.organization || '',
    researchInterests: row.research_interests || '',
    role: row.role,
    status: row.status,
    avatarUrl: row.avatar_stored_name
      ? `/api/users/${row.id}/avatar?v=${encodeURIComponent(row.avatar_stored_name)}`
      : row.avatar_url || '',
    homeBackgroundUrl: legacy.backgroundStoredName
      ? `/api/auth/me/home-background?v=${encodeURIComponent(legacy.backgroundStoredName)}`
      : '',
    homeBackgroundUrls: homeSlides.map((slide) => slide.backgroundUrl),
    homeHeroTitles: legacy.titles,
    homeSlides,
    createdAt: row.created_at,
    lastSeen: row.last_seen,
  };
}

export function getUserHomeSlides(row) {
  return normalizeStoredHomeSlides(row);
}

export function resolveUserHomeSlide(row, reference) {
  const slides = normalizeStoredHomeSlides(row);
  const exact = slides.find((slide) => slide.id === reference);
  if (exact) return exact;
  if (/^[0-2]$/.test(String(reference || ''))) {
    return slides[Number(reference)] || null;
  }
  return null;
}

export function getUserById(userId) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
}

export function getUserByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(String(email || ''));
}

export function updateUserAvatar(userId, avatarStoredName) {
  const user = getUserById(userId);
  if (!user) {
    const err = new Error('用户不存在');
    err.status = 404;
    throw err;
  }
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE users SET avatar_stored_name = ?, last_seen = ? WHERE id = ?')
      .run(avatarStoredName, iso(), userId);
    const updated = publicUser(getUserById(userId));
    db.exec('COMMIT');
    return { user: updated, previousAvatarStoredName: user.avatar_stored_name || null };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function updateUserHomeBackground(userId, homeBackgroundStoredName) {
  return updateUserHomeSlideBackground(userId, null, homeBackgroundStoredName);
}

export function updateUserHomeSlideBackground(userId, slideId, homeBackgroundStoredName) {
  const user = getUserById(userId);
  if (!user) {
    const err = new Error('用户不存在');
    err.status = 404;
    throw err;
  }
  const previousSlides = normalizeStoredHomeSlides(user);
  const nextSlides = previousSlides.map((slide) => ({ ...slide }));
  if (slideId == null) {
    for (const slide of nextSlides) slide.backgroundStoredName = homeBackgroundStoredName || null;
  } else {
    const slide = nextSlides.find((item) => item.id === slideId);
    if (!slide) {
      const err = new Error('主页轮播页不存在');
      err.status = 404;
      throw err;
    }
    slide.backgroundStoredName = homeBackgroundStoredName || null;
  }
  db.exec('BEGIN');
  try {
    persistHomeSlides(userId, nextSlides);
    const updated = publicUser(getUserById(userId));
    db.exec('COMMIT');
    return {
      user: updated,
      previousHomeBackgroundStoredName: previousSlides[0]?.backgroundStoredName || null,
      previousHomeBackgroundStoredNames: [
        ...new Set(previousSlides.map((slide) => slide.backgroundStoredName).filter(Boolean)),
      ],
    };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function updateUserHomeSlides(userId, slides) {
  const user = getUserById(userId);
  if (!user) {
    const err = new Error('用户不存在');
    err.status = 404;
    throw err;
  }
  const previousSlides = normalizeStoredHomeSlides(user);
  const previousById = new Map(previousSlides.map((slide) => [slide.id, slide]));
  const nextSlides = slides.map((slide) => ({
    id: slide.id,
    title: slide.title,
    backgroundStoredName: previousById.get(slide.id)?.backgroundStoredName || null,
  }));
  const nextNames = new Set(nextSlides.map((slide) => slide.backgroundStoredName).filter(Boolean));
  const removedHomeBackgroundStoredNames = [
    ...new Set(
      previousSlides
        .map((slide) => slide.backgroundStoredName)
        .filter((name) => name && !nextNames.has(name)),
    ),
  ];
  db.exec('BEGIN');
  try {
    persistHomeSlides(userId, nextSlides);
    const updated = publicUser(getUserById(userId));
    db.exec('COMMIT');
    return { user: updated, removedHomeBackgroundStoredNames };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function isHomeBackgroundStoredNameInUse(storedName) {
  if (!storedName) return false;
  return db.prepare(`
    SELECT home_background_stored_name, home_slides_json, home_hero_titles
    FROM users
  `).all().some((row) =>
    normalizeStoredHomeSlides(row).some(
      (slide) => slide.backgroundStoredName === storedName,
    ),
  );
}

export function updateUserHomeHeroTitles(userId, titles) {
  const user = getUserById(userId);
  if (!user) {
    const err = new Error('用户不存在');
    err.status = 404;
    throw err;
  }
  const currentSlides = normalizeStoredHomeSlides(user);
  const nextSlides = currentSlides.map((slide, index) => ({
    id: slide.id,
    title: index < 3 ? titles[index] || '' : slide.title,
  }));
  return updateUserHomeSlides(userId, nextSlides).user;
}

export function createRegisteredUser({ name, email, passwordHash }) {
  const created = iso();
  const displayName = String(name || '').trim().slice(0, 60) || '用户';
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const result = db.prepare(`
    INSERT INTO users (name, display_name, email, role, status, password_hash, created_at, last_seen)
    VALUES (?, ?, ?, 'editor', 'active', ?, ?, ?)
  `).run(displayName, displayName, normalizedEmail, passwordHash, created, created);
  const userId = Number(result.lastInsertRowid);
  audit('register', 'user', userId, `普通用户注册 ${normalizedEmail}`);
  return getUserById(userId);
}

const MAX_PROJECT_NAME_LENGTH = 120;
const MAX_PROJECT_DESCRIPTION_LENGTH = 2000;

function projectError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function projectConflict(projectId, actor) {
  const latest = projectListItem(projectId, actor);
  const err = projectError('项目已被他人更新，请基于最新版本继续编辑', 409);
  err.conflict = true;
  err.latest = latest;
  err.currentVersion = latest?.version ?? null;
  return err;
}

function validateProjectMetadata(changes, current = null) {
  const hasName = Object.hasOwn(changes || {}, 'name');
  const hasDescription = Object.hasOwn(changes || {}, 'description');
  if (current && !hasName && !hasDescription) throw projectError('请提供要修改的项目名称或描述');

  const name = hasName ? String(changes.name ?? '').trim() : current?.name;
  if (!name) throw projectError('项目名称不能为空');
  if (name.length > MAX_PROJECT_NAME_LENGTH) throw projectError(`项目名称不能超过 ${MAX_PROJECT_NAME_LENGTH} 个字符`);

  const description = hasDescription ? String(changes.description ?? '') : current?.description || '';
  if (description.length > MAX_PROJECT_DESCRIPTION_LENGTH) {
    throw projectError(`项目描述不能超过 ${MAX_PROJECT_DESCRIPTION_LENGTH} 个字符`);
  }
  return { name, description };
}

export function createProjectOwnedBy(user, { name, description = '' }) {
  const created = iso();
  const metadata = validateProjectMetadata({ name, description });
  const result = db.prepare(`
    INSERT INTO projects (name, description, owner_user_id, status, created_at, updated_at)
    VALUES (?, ?, ?, 'active', ?, ?)
  `).run(metadata.name, metadata.description, user.id, created, created);
  const projectId = Number(result.lastInsertRowid);
  db.prepare(`
    INSERT INTO project_members (project_id, user_id, role, created_at)
    VALUES (?, ?, 'owner', ?)
  `).run(projectId, user.id, created);
  audit('create', 'project', projectId, `用户 ${user.email || user.id} 创建项目“${metadata.name}”`);
  return listProjects().find((project) => project.id === projectId);
}

export function projectListItem(projectId, actor) {
  const project = listProjects().find((item) => item.id === projectId);
  if (!project) return null;
  const myRole = actor.role === 'admin' ? 'admin' : membershipForProject(actor.id, projectId)?.role;
  return { ...project, my_role: myRole || null };
}

function updateProjectRecord(projectId, changes, actor, { coverStoredName, requireMetadata = false, expectedVersion } = {}) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
    if (!project) throw projectError('项目不存在', 404);
    if (!canEditProject(actor, projectId)) throw projectError('仅项目所有者或数据管理员可修改项目', 403);
    if (expectedVersion !== undefined && project.version !== expectedVersion) throw projectConflict(projectId, actor);

    const hasMetadata = Object.hasOwn(changes || {}, 'name') || Object.hasOwn(changes || {}, 'description');
    if (requireMetadata && !hasMetadata) throw projectError('请提供要修改的项目名称或描述');
    const metadata = hasMetadata
      ? validateProjectMetadata(changes, project)
      : { name: project.name, description: project.description };
    const nextCoverStoredName = coverStoredName === undefined ? project.cover_stored_name : coverStoredName;
    const result = db.prepare(`
      UPDATE projects
      SET name = ?, description = ?, cover_stored_name = ?, updated_at = ?, version = version + 1
      WHERE id = ? AND version = ?
    `).run(metadata.name, metadata.description, nextCoverStoredName, iso(), projectId, project.version);
    if (result.changes !== 1) throw projectConflict(projectId, actor);
    const updatedProject = projectListItem(projectId, actor);
    db.exec('COMMIT');
    return {
      project: updatedProject,
      previousCoverStoredName: project.cover_stored_name || null,
      metadataChanged: hasMetadata,
    };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function updateProjectMetadata(projectId, changes, actor, expectedVersion) {
  const result = updateProjectRecord(projectId, changes, actor, { requireMetadata: true, expectedVersion });
  audit('update', 'project', projectId, `更新项目元数据“${result.project.name}”`);
  return result.project;
}

export function updateProjectMetadataAndCover(projectId, changes, actor, coverStoredName, expectedVersion) {
  return updateProjectRecord(projectId, changes, actor, { coverStoredName, expectedVersion });
}

export function deleteEmptyProject(projectId, actor) {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) throw projectError('项目不存在', 404);
  if (!canEditProject(actor, projectId)) throw projectError('仅项目所有者或数据管理员可删除项目', 403);

  const mapCount = Number(db.prepare('SELECT COUNT(*) AS count FROM maps WHERE project_id = ?').get(projectId).count);
  if (mapCount > 0) {
    throw projectError('项目中仍有地图（包括回收站地图），请先移动或永久删除这些地图', 409);
  }

  db.prepare('DELETE FROM projects WHERE id = ?').run(projectId);
  audit('delete', 'project', projectId, `删除空项目“${project.name}”`);
  return { coverStoredName: project.cover_stored_name || null };
}

function assertProjectOwner(projectId, actor) {
  const membership = membershipForProject(actor.id, projectId);
  const allowed = actor.role === 'admin' || membership?.role === 'owner';
  if (!allowed) {
    const err = new Error('仅项目所有者可管理成员');
    err.status = 403;
    throw err;
  }
}

function countOwners(projectId) {
  return Number(db.prepare("SELECT COUNT(*) AS count FROM project_members WHERE project_id = ? AND role = 'owner'").get(projectId).count);
}

export function listProjectMembers(projectId, actor) {
  if (!canAccessProject(actor, projectId)) {
    const err = new Error('无权查看该项目成员');
    err.status = 403;
    throw err;
  }
  return db.prepare(`
    SELECT pm.project_id AS projectId, pm.user_id AS userId, pm.role, pm.created_at AS createdAt,
      u.email, COALESCE(NULLIF(u.display_name, ''), u.name) AS name, u.avatar_url, u.avatar_stored_name
    FROM project_members pm
    JOIN users u ON u.id = pm.user_id
    WHERE pm.project_id = ?
    ORDER BY CASE pm.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, pm.created_at, u.id
  `).all(projectId).map((member) => {
    const result = {
      ...member,
      avatarUrl: member.avatar_stored_name
        ? `/api/users/${member.userId}/avatar?v=${encodeURIComponent(member.avatar_stored_name)}`
        : member.avatar_url || '',
    };
    delete result.avatar_url;
    delete result.avatar_stored_name;
    return result;
  });
}

export function inviteProjectMember(projectId, { email, role = 'editor', actor }) {
  assertProjectOwner(projectId, actor);
  const invitee = getUserByEmail(email);
  if (!invitee) {
    const err = new Error('该邮箱用户不存在，请对方先注册');
    err.status = 404;
    throw err;
  }
  if (invitee.id === actor.id && actor.role !== 'admin') {
    const err = new Error('不能邀请自己');
    err.status = 400;
    throw err;
  }
  const memberRole = role === 'viewer' ? 'viewer' : 'editor';
  db.prepare(`
    INSERT INTO project_members (project_id, user_id, role, created_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(project_id, user_id) DO UPDATE SET role = excluded.role
  `).run(projectId, invitee.id, memberRole, iso());
  audit('invite', 'project', projectId, `邀请 ${invitee.email} 为 ${memberRole}`);
  return {
    projectId,
    userId: invitee.id,
    email: invitee.email,
    name: invitee.display_name || invitee.name,
    role: memberRole,
  };
}

export function updateProjectMemberRole(projectId, userId, role, actor) {
  assertProjectOwner(projectId, actor);
  const member = db.prepare('SELECT * FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId);
  if (!member) {
    const err = new Error('成员不存在');
    err.status = 404;
    throw err;
  }
  const nextRole = role === 'viewer' ? 'viewer' : role === 'owner' ? 'owner' : 'editor';
  if (member.role === 'owner' && nextRole !== 'owner' && countOwners(projectId) <= 1) {
    const err = new Error('不能降级唯一所有者，请先转让所有权');
    err.status = 409;
    throw err;
  }
  db.prepare('UPDATE project_members SET role = ? WHERE project_id = ? AND user_id = ?').run(nextRole, projectId, userId);
  if (nextRole === 'owner') {
    db.prepare('UPDATE projects SET owner_user_id = ?, updated_at = ? WHERE id = ?').run(userId, iso(), projectId);
  }
  audit('update', 'project_member', `${projectId}:${userId}`, `role=${nextRole}`);
  return listProjectMembers(projectId, actor).find((row) => row.userId === userId);
}

export function removeProjectMember(projectId, userId, actor) {
  assertProjectOwner(projectId, actor);
  const member = db.prepare('SELECT * FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId);
  if (!member) {
    const err = new Error('成员不存在');
    err.status = 404;
    throw err;
  }
  if (member.role === 'owner' && countOwners(projectId) <= 1) {
    const err = new Error('不能移除唯一所有者，请先转让所有权');
    err.status = 409;
    throw err;
  }
  db.prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?').run(projectId, userId);
  audit('remove', 'project_member', `${projectId}:${userId}`, '移除项目成员');
  return { ok: true };
}

export function transferProjectOwnership(projectId, toUserId, actor) {
  assertProjectOwner(projectId, actor);
  const target = db.prepare('SELECT * FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, toUserId);
  if (!target) {
    const err = new Error('目标用户不是项目成员');
    err.status = 404;
    throw err;
  }
  const created = iso();
  db.exec('BEGIN');
  try {
    db.prepare("UPDATE project_members SET role = 'editor' WHERE project_id = ? AND role = 'owner'").run(projectId);
    db.prepare(`
      INSERT INTO project_members (project_id, user_id, role, created_at)
      VALUES (?, ?, 'owner', ?)
      ON CONFLICT(project_id, user_id) DO UPDATE SET role = 'owner'
    `).run(projectId, toUserId, created);
    db.prepare('UPDATE projects SET owner_user_id = ?, updated_at = ? WHERE id = ?').run(toUserId, created, projectId);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  audit('transfer', 'project', projectId, `所有权转让给用户 ${toUserId}`);
  return listProjectMembers(projectId, actor);
}

// —— 微信登录 ——
export function findWechatAccount({ platform, openid, unionid }) {
  if (unionid) {
    const byUnion = db.prepare('SELECT * FROM wechat_accounts WHERE unionid = ?').get(unionid);
    if (byUnion) return byUnion;
  }
  return db.prepare('SELECT * FROM wechat_accounts WHERE platform = ? AND openid = ?').get(platform, openid);
}

// 首位注册用户自动成为数据管理员（bootstrap）。
export function findOrCreateWechatUser({ platform, openid, unionid, nickname, avatar }) {
  const existing = findWechatAccount({ platform, openid, unionid });
  if (existing) {
    db.prepare(`
      UPDATE wechat_accounts
      SET last_login_at = ?, nickname = COALESCE(NULLIF(?, ''), nickname), avatar_url = COALESCE(NULLIF(?, ''), avatar_url)
      WHERE id = ?
    `).run(iso(), nickname || '', avatar || '', existing.id);
    if (avatar) db.prepare('UPDATE users SET avatar_url = ? WHERE id = ? AND avatar_url = ?').run(avatar, existing.user_id, '');
    return getUserById(existing.user_id);
  }
  const created = iso();
  const displayName = (nickname || '微信用户').slice(0, 60);
  const email = `${platform}_${openid}@wx.local`;
  const userResult = db.prepare(`
    INSERT INTO users (name, display_name, email, role, status, avatar_url, created_at, last_seen)
    VALUES (?, ?, ?, 'editor', 'active', ?, ?, ?)
  `).run(displayName, displayName, email, avatar || '', created, created);
  const userId = Number(userResult.lastInsertRowid);
  db.prepare(`
    INSERT INTO wechat_accounts (user_id, openid, unionid, platform, nickname, avatar_url, created_at, last_login_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(userId, openid, unionid || '', platform, nickname || '', avatar || '', created, created);
  const adminCount = Number(db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get().count);
  if (adminCount === 0) {
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(userId);
    audit('bootstrap', 'user', userId, '首位微信登录用户自动设为数据管理员');
  } else {
    audit('register', 'user', userId, `微信用户注册（${platform}）`);
  }
  return getUserById(userId);
}

// —— 项目成员权限 ——
export function membershipForMap(userId, mapId) {
  return db.prepare(`
    SELECT pm.role FROM project_members pm
    JOIN maps m ON m.project_id = pm.project_id
    WHERE m.id = ? AND pm.user_id = ?
  `).get(mapId, userId) || null;
}

export function membershipForProject(userId, projectId) {
  return db.prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId) || null;
}

export function canEditMap(user, mapId) {
  if (!user) return false;
  if (!db.prepare('SELECT 1 FROM maps WHERE id = ? AND deleted_at IS NULL').get(mapId)) return false;
  if (user.role === 'admin') return true;
  const membership = membershipForMap(user.id, mapId);
  return membership?.role === 'owner' || membership?.role === 'editor';
}

export function canViewMap(user, mapId) {
  if (!user) return false;
  if (!db.prepare('SELECT 1 FROM maps WHERE id = ? AND deleted_at IS NULL').get(mapId)) return false;
  if (user.role === 'admin') return true;
  return Boolean(membershipForMap(user.id, mapId));
}

export function canManageMap(user, mapId) {
  if (!user) return false;
  if (!db.prepare('SELECT 1 FROM maps WHERE id = ?').get(mapId)) return false;
  return user.role === 'admin' || membershipForMap(user.id, mapId)?.role === 'owner';
}

export function canEditProject(user, projectId) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const membership = membershipForProject(user.id, projectId);
  return membership?.role === 'owner';
}

export function canAccessProject(user, projectId) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return Boolean(membershipForProject(user.id, projectId));
}

// 个人工作空间按项目成员关系筛选；全站管理使用 listProjects / listMaps。
export function listVisibleProjects(user) {
  const all = listProjects();
  if (!user) return [];
  const memberRows = db.prepare('SELECT project_id, role FROM project_members WHERE user_id = ?').all(user.id);
  const roleByProject = new Map(memberRows.map((row) => [row.project_id, row.role]));
  return all
    .filter((project) => roleByProject.has(project.id))
    .map((project) => ({ ...project, my_role: roleByProject.get(project.id) }));
}

export function listVisibleMaps(user) {
  return visibleMapRows(user, false);
}

export function listVisibleTrashMaps(user) {
  return visibleMapRows(user, true);
}

export function getTrashedMapForUser(user, mapId) {
  if (!canManageMap(user, mapId)) return null;
  return visibleMapRows(user, true, mapId)[0] || null;
}

function visibleMapRows(user, trashed, mapId = null) {
  if (!user) return [];
  const rows = db.prepare(`
    SELECT m.*, p.name AS project_name, p.owner_user_id,
      pm.role AS my_role,
      EXISTS(SELECT 1 FROM map_favorites mf WHERE mf.map_id = m.id AND mf.user_id = ?) AS is_favorite,
      (SELECT COUNT(*) FROM layers l WHERE l.map_id = m.id) AS layer_count,
      (SELECT COUNT(*) FROM features f JOIN layers l ON l.id = f.layer_id WHERE l.map_id = m.id) AS feature_count
    FROM maps m
    LEFT JOIN projects p ON p.id = m.project_id
    LEFT JOIN project_members pm ON pm.project_id = m.project_id AND pm.user_id = ?
    WHERE m.deleted_at IS ${trashed ? 'NOT ' : ''}NULL
      AND ${mapId !== null ? 'm.id = ?' : trashed ? "pm.role = 'owner'" : 'pm.role IS NOT NULL'}
    ORDER BY ${trashed ? 'm.deleted_at' : 'm.updated_at'} DESC, m.id DESC
  `).all(user.id, user.id, ...(mapId !== null ? [mapId] : []));
  return rows.map((map) => ({
    ...map,
    cover_url: map.cover_stored_name ? `/api/maps/${map.id}/cover?v=${encodeURIComponent(map.cover_stored_name)}` : null,
    is_owner: map.owner_user_id === user.id || map.my_role === 'owner',
    is_favorite: Boolean(map.is_favorite),
  })).map((map) => {
    delete map.cover_stored_name;
    return serializeBaseMapFeatures(map);
  });
}

export function setMapFavorite(user, mapId, favorite) {
  if (!canViewMap(user, mapId)) {
    const error = new Error('无权收藏该地图');
    error.status = 403;
    throw error;
  }
  if (favorite) {
    db.prepare('INSERT OR IGNORE INTO map_favorites (map_id, user_id, created_at) VALUES (?, ?, ?)').run(mapId, user.id, iso());
  } else {
    db.prepare('DELETE FROM map_favorites WHERE map_id = ? AND user_id = ?').run(mapId, user.id);
  }
  return { id: mapId, is_favorite: favorite };
}

export function normalizeGlobalRole(role) {
  return role === 'admin' ? 'admin' : 'editor';
}

function contentError(message, status = 400, details = {}) {
  return Object.assign(new Error(message), { status, ...details });
}

const customColumnIdPattern = /^col_[A-Za-z0-9_-]{1,72}$/;
const reservedCustomColumnNames = new Set([
  'name', 'description', 'type', 'longitude', 'latitude', 'geometry', 'id', 'layer',
  '名称', '说明',
]);
const unsafeObjectKeys = new Set(['__proto__', 'prototype', 'constructor']);

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function normalizedColumnName(value) {
  return String(value).trim().toLocaleLowerCase('en-US');
}

export function validateCustomColumns(value) {
  if (!Array.isArray(value) || value.length > 50) throw contentError('自定义列必须为不超过 50 项的数组');
  const ids = new Set();
  const names = new Set();
  return value.map((column) => {
    if (!isPlainObject(column) || typeof column.id !== 'string' || !customColumnIdPattern.test(column.id)) {
      throw contentError('自定义列 ID 格式无效');
    }
    if (typeof column.name !== 'string') throw contentError('自定义列名称必须为字符串');
    const name = column.name.trim();
    const normalized = normalizedColumnName(name);
    if (!name || name.length > 80) throw contentError('自定义列名称长度应为 1 到 80 个字符');
    if (reservedCustomColumnNames.has(normalized)) throw contentError(`“${name}”是保留列名`);
    if (ids.has(column.id)) throw contentError('自定义列 ID 不能重复');
    if (names.has(normalized)) throw contentError('自定义列名称不能重复');
    ids.add(column.id);
    names.add(normalized);
    return { id: column.id, name };
  });
}

export function validateFeatureProperties(value, columns, { partial = false } = {}) {
  if (!isPlainObject(value)) throw contentError('自定义字段值必须为普通对象');
  const allowed = new Set(validateCustomColumns(columns).map((column) => column.id));
  const normalized = {};
  for (const [key, cell] of Object.entries(value)) {
    if (unsafeObjectKeys.has(key) || !allowed.has(key)) throw contentError(`未知的自定义列：${key}`);
    if (typeof cell !== 'string' || cell.length > 10_000) throw contentError('自定义字段值必须为不超过 10000 个字符的字符串');
    normalized[key] = cell;
  }
  if (!partial) return normalized;
  return normalized;
}

function uniqueMovedColumnId(preferredId, usedIds) {
  if (!usedIds.has(preferredId)) return preferredId;
  let candidate;
  do candidate = `col_${crypto.randomUUID()}`; while (usedIds.has(candidate));
  return candidate;
}

// Moving a feature between ordinary layers keeps every cell. Columns with the
// same case-insensitive name are mapped to the destination definition; missing
// definitions are copied, preserving their IDs whenever possible.
export function reconcileFeatureCustomData(sourceLayerId, targetLayerId, properties) {
  const source = db.prepare('SELECT columns_json FROM layers WHERE id = ?').get(sourceLayerId);
  const target = db.prepare('SELECT columns_json FROM layers WHERE id = ?').get(targetLayerId);
  if (!source || !target) throw contentError('图层不存在', 404);
  const sourceColumns = validateCustomColumns(parseJson(source.columns_json, []));
  const targetColumns = validateCustomColumns(parseJson(target.columns_json, []));
  const sourceProperties = validateFeatureProperties(properties, sourceColumns);
  if (sourceLayerId === targetLayerId) return { columns: targetColumns, properties: sourceProperties, changed: false };

  const targetByName = new Map(targetColumns.map((column) => [normalizedColumnName(column.name), column]));
  const usedIds = new Set(targetColumns.map((column) => column.id));
  const nextColumns = [...targetColumns];
  const nextProperties = {};
  for (const sourceColumn of sourceColumns) {
    if (!Object.hasOwn(sourceProperties, sourceColumn.id)) continue;
    let destination = targetByName.get(normalizedColumnName(sourceColumn.name));
    if (!destination) {
      destination = { id: uniqueMovedColumnId(sourceColumn.id, usedIds), name: sourceColumn.name };
      if (nextColumns.length >= 50) throw contentError('目标图层自定义列已达到 50 列，无法移动要素', 409);
      nextColumns.push(destination);
      targetByName.set(normalizedColumnName(destination.name), destination);
      usedIds.add(destination.id);
    }
    nextProperties[destination.id] = sourceProperties[sourceColumn.id];
  }
  const changed = JSON.stringify(nextColumns) !== JSON.stringify(targetColumns);
  if (changed) {
    db.prepare('UPDATE layers SET columns_json = ?, updated_at = ?, version = version + 1 WHERE id = ?')
      .run(JSON.stringify(nextColumns), iso(), targetLayerId);
  }
  return { columns: nextColumns, properties: nextProperties, changed };
}

function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function touchMap(mapId, updated = iso()) {
  db.prepare('UPDATE maps SET updated_at = ?, version = version + 1 WHERE id = ?').run(updated, mapId);
}

function assertPermutation(requested, existing, message) {
  if (!Array.isArray(requested) || requested.length !== existing.length
    || requested.some((value) => !Number.isSafeInteger(value) || value <= 0)
    || new Set(requested).size !== requested.length
    || requested.some((value) => !existing.includes(value))) {
    throw contentError(message);
  }
}

function validDirectionsPosition(position) {
  return Array.isArray(position) && position.length === 2 && position.every((value) => typeof value === 'number' && Number.isFinite(value))
    && Math.abs(position[0]) <= 180 && Math.abs(position[1]) <= 90;
}

export function validateDirectionsPayload(geometry, style) {
  if (geometry?.type !== 'LineString' || !Array.isArray(geometry.coordinates)
    || geometry.coordinates.length < 2 || geometry.coordinates.length > 100_000
    || !geometry.coordinates.every(validDirectionsPosition)) {
    throw contentError('路线必须包含有效的 LineString 道路坐标');
  }
  if (!style || typeof style !== 'object' || Array.isArray(style)) throw contentError('缺少路线样式和规划数据');
  const route = style.routeData;
  if (!route || typeof route !== 'object' || Array.isArray(route)
    || !['driving', 'walking', 'cycling'].includes(route.mode)
    || !Array.isArray(route.stops) || route.stops.length < 2 || route.stops.length > 10
    || !route.stops.every((stop) => validDirectionsPosition(stop?.position))
    || !Number.isFinite(route.distance) || route.distance < 0
    || !Number.isFinite(route.duration) || route.duration < 0
    || !Array.isArray(route.steps)
    || !Number.isInteger(route.selectedAlternativeIndex) || route.selectedAlternativeIndex < 0) {
    throw contentError('路线需要有效的出行方式、起终点、里程、时间和规划结果');
  }
  if (route.segmentPaths !== undefined && (!Array.isArray(route.segmentPaths)
    || route.segmentPaths.length !== route.stops.length - 1
    || !route.segmentPaths.every((segment) => Array.isArray(segment) && segment.length >= 1 && segment.every(validDirectionsPosition)))) {
    throw contentError('路线分段与起终点数量不一致');
  }
}

function migrateLegacyDirections() {
  transaction(() => {
    const rows = db.prepare(`SELECT f.*, l.map_id, l.visible AS source_visible FROM features f JOIN layers l ON l.id = f.layer_id
      WHERE l.kind = 'features' AND f.type = 'LineString' ORDER BY l.map_id, l.position, l.id, f.position, f.id`).all();
    const touchedMaps = new Set();
    const touchedLayers = new Set();
    const updated = iso();
    for (const feature of rows) {
      const geometry = parseJson(feature.geometry_json);
      const style = parseJson(feature.style_json);
      try { validateDirectionsPayload(geometry, style); } catch { continue; }
      const position = Number(db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS position FROM layers WHERE map_id = ?').get(feature.map_id).position);
      const result = db.prepare(`INSERT INTO layers (map_id, name, kind, visible, position, style_json, created_at, updated_at)
        VALUES (?, ?, 'directions', ?, ?, ?, ?, ?)`)
        .run(feature.map_id, feature.name, feature.source_visible, position, JSON.stringify({ color: style.color || '#1a73e8' }), updated, updated);
      db.prepare('UPDATE features SET layer_id = ?, position = 0, updated_at = ?, version = version + 1 WHERE id = ?')
        .run(Number(result.lastInsertRowid), updated, feature.id);
      touchedMaps.add(feature.map_id);
      touchedLayers.add(feature.layer_id);
    }
    for (const layerId of touchedLayers) {
      const ordered = db.prepare('SELECT id FROM features WHERE layer_id = ? ORDER BY position, id').all(layerId);
      ordered.forEach((row, position) => db.prepare('UPDATE features SET position = ?, updated_at = ?, version = version + 1 WHERE id = ?').run(position, updated, row.id));
      db.prepare('UPDATE layers SET updated_at = ?, version = version + 1 WHERE id = ?').run(updated, layerId);
    }
    for (const mapId of touchedMaps) {
      touchMap(mapId, updated);
      audit('migrate-directions', 'map', mapId, '将有效旧路线迁移到独立路线图层，保留要素和媒体');
    }
  });
}

export function saveMapDirections(mapId, body) {
  validateDirectionsPayload(body.geometry, body.style);
  for (const key of ['layerId', 'featureId']) {
    if (body[key] !== undefined && (!Number.isSafeInteger(body[key]) || body[key] <= 0)) throw contentError('无效路线图层或要素 ID');
  }
  return transaction(() => {
    const latest = getMap(mapId);
    if (!latest) throw contentError('地图不存在', 404);
    if (body.expectedFingerprint !== undefined && body.expectedFingerprint !== latest.contentFingerprint) {
      throw contentError('地图已被更新，请基于最新内容继续编辑', 409, { conflict: true, latest, currentFingerprint: latest.contentFingerprint });
    }
    let layer = body.layerId ? latest.layers.find((item) => item.id === body.layerId) : null;
    if (body.featureId && !body.layerId) layer = latest.layers.find((item) => item.features.some((feature) => feature.id === body.featureId));
    if ((body.layerId || body.featureId) && !layer) throw contentError('目标路线必须属于当前地图');
    if (layer && layer.kind !== 'directions') throw contentError('目标图层必须为路线图层');
    if (layer && (layer.features.length !== 1 || (body.featureId && layer.features[0].id !== body.featureId))) {
      throw contentError('路线要素必须属于该路线图层，且每个图层只保留一条路线');
    }
    const routeFeature = layer?.features[0];
    const currentVersion = routeFeature?.version ?? latest.version;
    if (body.expectedVersion !== undefined) {
      if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion <= 0) throw contentError('无效路线版本');
      if (body.expectedVersion !== currentVersion) throw contentError('路线已被更新，请基于最新版本继续编辑', 409, { conflict: true, latest, currentVersion });
    }
    const updated = iso();
    const name = String(body.name ?? routeFeature?.name ?? '路线').trim().slice(0, 180) || '路线';
    const description = String(body.description ?? routeFeature?.description ?? '');
    let layerId = layer?.id;
    let featureId = routeFeature?.id;
    const created = !layer;
    if (created) {
      const position = Number(db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS position FROM layers WHERE map_id = ?').get(mapId).position);
      const result = db.prepare(`INSERT INTO layers (map_id, name, kind, visible, position, style_json, created_at, updated_at)
        VALUES (?, ?, 'directions', 1, ?, ?, ?, ?)`)
        .run(mapId, name.slice(0, 120), position, JSON.stringify({ color: body.style.color || '#1a73e8' }), updated, updated);
      layerId = Number(result.lastInsertRowid);
      const featureResult = db.prepare(`INSERT INTO features (layer_id, type, name, description, geometry_json, style_json, position, created_at, updated_at)
        VALUES (?, 'LineString', ?, ?, ?, ?, 0, ?, ?)`)
        .run(layerId, name, description, JSON.stringify(body.geometry), JSON.stringify(body.style), updated, updated);
      featureId = Number(featureResult.lastInsertRowid);
    } else {
      db.prepare(`UPDATE features SET name = ?, description = ?, geometry_json = ?, style_json = ?, updated_at = ?, version = version + 1 WHERE id = ?`)
        .run(name, description, JSON.stringify(body.geometry), JSON.stringify(body.style), updated, featureId);
      const layerName = layer.name === routeFeature.name ? name.slice(0, 120) : layer.name;
      db.prepare('UPDATE layers SET name = ?, updated_at = ?, version = version + 1 WHERE id = ?').run(layerName, updated, layerId);
    }
    touchMap(mapId, updated);
    return {
      ...getMap(mapId), savedLayerId: layerId, savedFeatureId: featureId,
      ...(created ? { createdLayerId: layerId, createdFeatureId: featureId } : {}),
    };
  });
}

export function reorderMapLayers(mapId, layerIds) {
  return transaction(() => {
    const existing = db.prepare('SELECT id FROM layers WHERE map_id = ? ORDER BY position, id').all(mapId).map((row) => row.id);
    assertPermutation(layerIds, existing, '必须提供当前地图全部图层的完整排列');
    const updated = iso();
    const statement = db.prepare('UPDATE layers SET position = ?, version = version + 1, updated_at = ? WHERE id = ?');
    layerIds.forEach((layerId, position) => statement.run(position, updated, layerId));
    touchMap(mapId, updated);
    return getMap(mapId);
  });
}

export function reorderLayerFeatures(mapId, layerId, featureIds) {
  return transaction(() => {
    if (!db.prepare('SELECT id FROM layers WHERE id = ? AND map_id = ?').get(layerId, mapId)) {
      throw contentError('目标图层必须属于当前地图');
    }
    const existing = db.prepare('SELECT id FROM features WHERE layer_id = ? ORDER BY position, id').all(layerId).map((row) => row.id);
    assertPermutation(featureIds, existing, '必须提供该图层全部要素的完整排列');
    const updated = iso();
    const statement = db.prepare('UPDATE features SET position = ?, version = version + 1, updated_at = ? WHERE id = ?');
    featureIds.forEach((featureId, position) => statement.run(position, updated, featureId));
    db.prepare('UPDATE layers SET updated_at = ?, version = version + 1 WHERE id = ?').run(updated, layerId);
    touchMap(mapId, updated);
    return getMap(mapId);
  });
}

export function updateMapStoryOrder(mapId, featureIds) {
  return transaction(() => {
    const existing = db.prepare(`
      SELECT f.id FROM features f
      JOIN layers l ON l.id = f.layer_id
      WHERE l.map_id = ?
      ORDER BY l.position, l.id, f.position, f.id
    `).all(mapId).map((row) => row.id);
    assertPermutation(featureIds, existing, '必须提供当前地图全部要素的完整排列');
    const updated = iso();
    db.prepare('UPDATE maps SET story_order_json = ?, updated_at = ?, version = version + 1 WHERE id = ?')
      .run(JSON.stringify(featureIds), updated, mapId);
    return getMap(mapId);
  });
}

export function moveMapFeature(mapId, featureId, layerId, index) {
  return transaction(() => {
    const feature = db.prepare('SELECT f.*, l.kind AS layer_kind FROM features f JOIN layers l ON l.id = f.layer_id WHERE f.id = ? AND l.map_id = ?').get(featureId, mapId);
    if (!feature) throw contentError('要素不存在', 404);
    const target = db.prepare('SELECT id, kind FROM layers WHERE id = ? AND map_id = ?').get(layerId, mapId);
    if (!target) {
      throw contentError('目标图层必须属于当前地图');
    }
    if (target.kind === 'directions' || feature.layer_kind === 'directions') throw contentError('路线图层不能搬入或搬出普通要素，请通过路线规划编辑');
    const targetIds = db.prepare('SELECT id FROM features WHERE layer_id = ? AND id != ? ORDER BY position, id').all(layerId, featureId).map((row) => row.id);
    if (!Number.isSafeInteger(index) || index < 0 || index > targetIds.length) throw contentError('无效要素位置');
    targetIds.splice(index, 0, featureId);
    const updated = iso();
    const reconciled = reconcileFeatureCustomData(feature.layer_id, layerId, parseJson(feature.properties_json));
    db.prepare('UPDATE features SET layer_id = ?, properties_json = ? WHERE id = ?')
      .run(layerId, JSON.stringify(reconciled.properties), featureId);
    const statement = db.prepare('UPDATE features SET position = ?, updated_at = ?, version = version + 1 WHERE id = ?');
    targetIds.forEach((itemId, position) => statement.run(position, updated, itemId));
    if (feature.layer_id !== layerId) {
      db.prepare('SELECT id FROM features WHERE layer_id = ? ORDER BY position, id').all(feature.layer_id)
        .forEach((row, position) => statement.run(position, updated, row.id));
    }
    db.prepare('UPDATE layers SET updated_at = ?, version = version + 1 WHERE id IN (?, ?)').run(updated, feature.layer_id, layerId);
    touchMap(mapId, updated);
    return getMap(mapId);
  });
}

export function updateMapLayerStyle(mapId, layerId, style, applyToFeatures) {
  if (!style || typeof style !== 'object' || Array.isArray(style)) throw contentError('无效图层样式');
  const allowed = new Set(['color', 'fillColor', 'fillOpacity', 'opacity', 'weight', 'icon']);
  for (const [key, value] of Object.entries(style)) {
    if (!allowed.has(key)) throw contentError('不支持的图层样式字段');
    if (['color', 'fillColor', 'icon'].includes(key) && (typeof value !== 'string' || !value || value.length > 80)) {
      throw contentError('无效图层颜色或图标');
    }
    if (['fillOpacity', 'opacity'].includes(key) && (!Number.isFinite(value) || value < 0 || value > 1)) throw contentError('透明度应为 0 到 1');
    if (key === 'weight' && (!Number.isFinite(value) || value < 1 || value > 30)) throw contentError('线宽应为 1 到 30');
  }
  if (typeof applyToFeatures !== 'boolean') throw contentError('applyToFeatures 必须为布尔值');
  return transaction(() => {
    const layer = db.prepare('SELECT * FROM layers WHERE id = ? AND map_id = ?').get(layerId, mapId);
    if (!layer) throw contentError('图层不存在', 404);
    const updated = iso();
    db.prepare('UPDATE layers SET style_json = ?, updated_at = ?, version = version + 1 WHERE id = ?')
      .run(JSON.stringify({ ...parseJson(layer.style_json), ...style }), updated, layerId);
    if (applyToFeatures) {
      const statement = db.prepare('UPDATE features SET style_json = ?, updated_at = ?, version = version + 1 WHERE id = ?');
      for (const feature of db.prepare('SELECT * FROM features WHERE layer_id = ?').all(layerId)) {
        const patch = { ...style };
        if (feature.type !== 'Point') delete patch.icon;
        if (feature.type !== 'Polygon') { delete patch.fillColor; delete patch.fillOpacity; }
        if (feature.type === 'Polygon' && style.color && !Object.hasOwn(style, 'fillColor')) patch.fillColor = style.color;
        statement.run(JSON.stringify({ ...parseJson(feature.style_json), ...patch }), updated, feature.id);
      }
    }
    touchMap(mapId, updated);
    return getMap(mapId);
  });
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function snapshotContent(map) {
  return {
    name: map.name, description: map.description, owner: map.owner, base_map: map.base_map,
    // Keep checkpoints for maps using the default display compatible across the migration.
    ...(map.base_map_features == null ? {} : { base_map_features: map.base_map_features }),
    story_order: map.story_order,
    layers: map.layers.map((layer) => ({
      id: layer.id, name: layer.name, kind: layer.kind, visible: layer.visible, position: layer.position,
      style: layer.style, columns: layer.columns, created_at: layer.created_at, version: layer.version,
      features: layer.features.map((feature) => ({
        id: feature.id, type: feature.type, name: feature.name,
        description: feature.__storedDescription ?? feature.description,
        geometry: feature.geometry, style: feature.style, properties: feature.properties, position: feature.position,
        ...(feature.detail_blocks == null ? {} : { detail_blocks: feature.detail_blocks }),
        created_at: feature.created_at, version: feature.version,
        attachmentIds: feature.attachments.map((attachment) => attachment.id).sort((a, b) => a - b),
      })),
    })),
  };
}

function fingerprintSnapshot(snapshot) {
  const content = {
    ...snapshot,
    layers: snapshot.layers.map(({ created_at: _created, version: _version, ...layer }) => ({
      ...layer,
      features: layer.features.map(({ created_at: _featureCreated, version: _featureVersion, ...feature }) => feature),
    })),
  };
  return crypto.createHash('sha256').update(stableJson(content)).digest('hex');
}

export function mapContentFingerprint(map) {
  return fingerprintSnapshot(snapshotContent(map));
}

export function createContentCheckpoint(mapId, userId) {
  const map = getMap(mapId);
  if (!map) throw contentError('地图不存在', 404);
  const snapshot = snapshotContent(map);
  const fingerprint = fingerprintSnapshot(snapshot);
  const token = crypto.randomBytes(24).toString('base64url');
  const created = iso();
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  transaction(() => {
    db.prepare('DELETE FROM content_checkpoints WHERE expires_at <= ?').run(created);
    db.prepare('INSERT INTO content_checkpoints (token, map_id, user_id, snapshot_json, fingerprint, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(token, mapId, userId, JSON.stringify(snapshot), fingerprint, created, expires);
    db.prepare(`DELETE FROM content_checkpoints WHERE map_id = ? AND user_id = ? AND token NOT IN (
      SELECT token FROM content_checkpoints WHERE map_id = ? AND user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 50
    )`).run(mapId, userId, mapId, userId);
  });
  return { token, fingerprint, expiresAt: expires };
}

export function restoreContentCheckpoint(mapId, userId, token, expectedFingerprint) {
  if (typeof token !== 'string' || typeof expectedFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(expectedFingerprint)) {
    throw contentError('恢复历史需要有效 checkpoint 和当前内容指纹');
  }
  return transaction(() => {
    const checkpoint = db.prepare('SELECT * FROM content_checkpoints WHERE token = ? AND map_id = ? AND user_id = ? AND expires_at > ?')
      .get(token, mapId, userId, iso());
    if (!checkpoint) throw contentError('历史记录不存在或已过期', 404);
    const latest = getMap(mapId);
    if (!latest) throw contentError('地图不存在', 404);
    const currentFingerprint = mapContentFingerprint(latest);
    if (currentFingerprint !== expectedFingerprint) {
      throw contentError('地图已被更新，请基于最新内容继续编辑', 409, { conflict: true, latest, currentFingerprint });
    }
    const snapshot = JSON.parse(checkpoint.snapshot_json);
    const currentMedia = latest.layers.flatMap((layer) => layer.features.flatMap((feature) => feature.attachments.map((item) => [item.id, feature.id]))).sort((a, b) => a[0] - b[0]);
    const targetMedia = snapshot.layers.flatMap((layer) => layer.features.flatMap((feature) => feature.attachmentIds.map((itemId) => [itemId, feature.id]))).sort((a, b) => a[0] - b[0]);
    if (JSON.stringify(currentMedia) !== JSON.stringify(targetMedia)) {
      throw contentError('附件已变化，无法恢复该历史记录；当前地图和媒体保持不变', 409, { code: 'HISTORY_MEDIA_CHANGED', latest, currentFingerprint });
    }
    // Snapshot IDs are server-generated. Check again before inserting deleted IDs so
    // a checkpoint can never move an entity out of another map.
    for (const layer of snapshot.layers) {
      const existing = db.prepare('SELECT map_id FROM layers WHERE id = ?').get(layer.id);
      if (existing && existing.map_id !== mapId) throw contentError('历史图层与其他地图冲突', 409);
      for (const feature of layer.features) {
        const existingFeature = db.prepare('SELECT l.map_id FROM features f JOIN layers l ON l.id = f.layer_id WHERE f.id = ?').get(feature.id);
        if (existingFeature && existingFeature.map_id !== mapId) throw contentError('历史要素与其他地图冲突', 409);
      }
    }
    const updated = iso();
    const layerIds = new Set(snapshot.layers.map((layer) => layer.id));
    const featureIds = new Set(snapshot.layers.flatMap((layer) => layer.features.map((feature) => feature.id)));
    const upsertLayer = db.prepare(`INSERT INTO layers (id, map_id, name, kind, visible, position, style_json, columns_json, created_at, updated_at, version)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, kind = excluded.kind, visible = excluded.visible, position = excluded.position,
        style_json = excluded.style_json, columns_json = excluded.columns_json, updated_at = excluded.updated_at, version = layers.version + 1`);
    for (const layer of snapshot.layers) {
      upsertLayer.run(layer.id, mapId, layer.name, layer.kind || 'features', Number(layer.visible), layer.position,
        JSON.stringify(layer.style), JSON.stringify(layer.columns || []), layer.created_at, updated, layer.version + 1);
    }
    const upsertFeature = db.prepare(`INSERT INTO features (id, layer_id, type, name, description, geometry_json, style_json, properties_json, detail_blocks_json, position, created_at, updated_at, version)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET layer_id = excluded.layer_id, type = excluded.type, name = excluded.name,
        description = excluded.description, geometry_json = excluded.geometry_json, style_json = excluded.style_json, properties_json = excluded.properties_json,
        detail_blocks_json = excluded.detail_blocks_json, position = excluded.position, updated_at = excluded.updated_at, version = features.version + 1`);
    for (const layer of snapshot.layers) {
      for (const feature of layer.features) {
        upsertFeature.run(feature.id, layer.id, feature.type, feature.name, feature.description,
          JSON.stringify(feature.geometry), JSON.stringify(feature.style), JSON.stringify(feature.properties || {}),
          feature.detail_blocks == null ? null : JSON.stringify(feature.detail_blocks),
          feature.position, feature.created_at, updated, feature.version + 1);
      }
    }
    for (const layer of latest.layers) {
      for (const feature of layer.features) {
        if (!featureIds.has(feature.id)) db.prepare('DELETE FROM features WHERE id = ?').run(feature.id);
      }
      if (!layerIds.has(layer.id)) db.prepare('DELETE FROM layers WHERE id = ?').run(layer.id);
    }
    db.prepare('UPDATE maps SET name = ?, description = ?, owner = ?, base_map = ?, base_map_features_json = ?, story_order_json = ?, updated_at = ?, version = version + 1 WHERE id = ?')
      .run(snapshot.name, snapshot.description, snapshot.owner, snapshot.base_map,
        snapshot.base_map_features == null ? null : JSON.stringify(snapshot.base_map_features),
        JSON.stringify(snapshot.story_order || []), updated, mapId);
    const map = getMap(mapId);
    return { map, fingerprint: mapContentFingerprint(map) };
  });
}

export const now = iso;
