import { existsSync, readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { parseEnv } from 'node:util';
import path from 'node:path';

const DEFAULT_TIMEOUT_MS = 12_000;
const MAX_JSONP_BYTES = 5 * 1024 * 1024;
const SERVICE_PREFIX = '/_AMapService';
const WEBAPI_ORIGIN = 'https://webapi.amap.com';
const RESTAPI_ORIGIN = 'https://restapi.amap.com';

// These are the AMap REST endpoints used by this application's JS API plugins.
const allowedRestPath = /^\/v3\/(?:assistant\/inputtips|place\/(?:text|around|polygon|detail)|geocode\/regeo|direction\/(?:driving|walking|bicycling))$/;
const exactRestPaths = new Set(['/v3/log/init']);
const safeCallbackName = /^jsonp_\d{1,10}_\d{10,16}_$/;

function trim(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function safeLocalEnv(projectRoot) {
  const file = path.join(projectRoot, '.env.local');
  if (!existsSync(file)) return {};
  try {
    return parseEnv(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

export function loadPublicPreviewAMapCredentials({
  env = process.env,
  projectRoot = path.resolve(import.meta.dirname, '..'),
} = {}) {
  const local = safeLocalEnv(projectRoot);
  return {
    key: trim(env.VITE_AMAP_KEY) || trim(local.VITE_AMAP_KEY),
    securityJsCode: trim(env.VITE_AMAP_SECURITY_JS_CODE) || trim(local.VITE_AMAP_SECURITY_JS_CODE),
  };
}

function targetFor(pathname) {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (normalized === '/v4/map/styles') return new URL(normalized, WEBAPI_ORIGIN);
  if (normalized === '/v4/direction/bicycling') return new URL(normalized, RESTAPI_ORIGIN);
  if (exactRestPaths.has(normalized)) return new URL(normalized, RESTAPI_ORIGIN);
  if (allowedRestPath.test(normalized)) return new URL(normalized, RESTAPI_ORIGIN);
  return null;
}

function forwardHeaders(response, res) {
  for (const header of ['content-type', 'cache-control', 'etag', 'last-modified']) {
    const value = response.headers.get(header);
    if (value) res.setHeader(header, value);
  }
  res.setHeader('x-content-type-options', 'nosniff');
}

async function readBoundedJson(response) {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_JSONP_BYTES) {
    throw new Error('AMap response is too large');
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_JSONP_BYTES) throw new Error('AMap response is too large');
  const value = JSON.parse(new TextDecoder().decode(bytes));
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('AMap response is not a JSON envelope');
  }
  return value;
}

function jsonpSource(callback, value) {
  const json = JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  return `${callback}(${json});`;
}

/**
 * Same-origin AMap service proxy for the temporary public preview.
 * Mount with `app.use('/_AMapService', createPublicPreviewAMapProxy(credentials))`.
 */
export function createPublicPreviewAMapProxy({
  key,
  securityJsCode,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const expectedKey = trim(key);
  const jscode = trim(securityJsCode);
  const requestTimeoutMs = Math.max(1_000, Math.min(30_000, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));
  if (!expectedKey || !jscode) throw new Error('Public preview AMap credentials are not configured');

  return async function publicPreviewAMapProxy(req, res) {
    if (!['GET', 'HEAD'].includes(req.method)) return res.sendStatus(405);
    let incoming;
    try {
      incoming = new URL(req.originalUrl, 'http://preview.local');
    } catch {
      return res.sendStatus(400);
    }
    const pathname = incoming.pathname.slice(SERVICE_PREFIX.length) || '/';
    const target = targetFor(pathname);
    if (!target) return res.sendStatus(404);

    const requestKey = incoming.searchParams.get('key');
    if (requestKey !== expectedKey) return res.sendStatus(403);
    const callbacks = incoming.searchParams.getAll('callback');
    if (callbacks.length > 1 || (callbacks[0] && !safeCallbackName.test(callbacks[0]))) {
      return res.sendStatus(400);
    }
    const callback = callbacks[0] || '';
    incoming.searchParams.delete('callback');
    incoming.searchParams.set('jscode', jscode);
    target.search = incoming.searchParams.toString();

    try {
      const upstream = await fetchImpl(target, {
        method: req.method,
        headers: { Accept: req.get('accept') || '*/*' },
        redirect: 'error',
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
      forwardHeaders(upstream, res);
      res.status(upstream.status);
      if (req.method === 'HEAD' || !upstream.body) return res.end();
      if (callback) {
        const payload = await readBoundedJson(upstream);
        res.type('application/javascript').send(jsonpSource(callback, payload));
        return;
      }
      Readable.fromWeb(upstream.body).on('error', () => res.destroy()).pipe(res);
    } catch {
      if (!res.headersSent) res.status(502).json({ error: '地图服务暂时不可用' });
      else res.destroy();
    }
  };
}
