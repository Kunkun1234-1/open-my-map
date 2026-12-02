// Use one loopback origin for the tunnel. Keep public visitors' data separate from the local workspace.
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../data/public-preview/', import.meta.url));
const site = path.join(root, 'site');
if (!existsSync(path.join(site, 'index.html'))) {
  throw new Error('Build the public preview first: npm run build:public-preview');
}

process.umask(0o077);
const storage = path.join(root, 'storage');
mkdirSync(storage, { recursive: true });
Object.assign(process.env, {
  OPEN_MY_MAP_PUBLIC_PREVIEW: '1',
  PORT: process.env.PORT || '8080',
  DB_PATH: path.join(storage, 'maps.sqlite'),
  UPLOAD_DIR: path.join(storage, 'uploads'),
  UPLOAD_TEMP_DIR: path.join(storage, 'upload-tmp'),
  COVER_DIR: path.join(storage, 'covers'),
  AVATAR_DIR: path.join(storage, 'avatars'),
  HOME_BACKGROUND_DIR: path.join(storage, 'home-backgrounds'),
});
await import('./index.js');
