import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPublicPreviewAMapProxy, loadPublicPreviewAMapCredentials } from './preview-amap.js';

async function startProxy(fetchImpl) {
  const app = express();
  app.use('/_AMapService', createPublicPreviewAMapProxy({
    key: 'configured-web-key',
    securityJsCode: 'server-only-jscode',
    fetchImpl,
  }));
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('credentials load from the trusted process first and local file second', () => {
  const projectRoot = mkdtempSync(path.join(os.tmpdir(), 'omm-amap-proxy-'));
  writeFileSync(path.join(projectRoot, '.env.local'), [
    'VITE_AMAP_KEY=file-key',
    'VITE_AMAP_SECURITY_JS_CODE=file-jscode',
  ].join('\n'));
  assert.deepEqual(loadPublicPreviewAMapCredentials({ projectRoot, env: {} }), {
    key: 'file-key', securityJsCode: 'file-jscode',
  });
  assert.deepEqual(loadPublicPreviewAMapCredentials({
    projectRoot,
    env: { VITE_AMAP_KEY: 'process-key', VITE_AMAP_SECURITY_JS_CODE: 'process-jscode' },
  }), { key: 'process-key', securityJsCode: 'process-jscode' });
});

test('proxy permits only the configured AMap key and fixed upstream routes', async (t) => {
  const targets = [];
  const proxy = await startProxy(async (url, options) => {
    targets.push({ url: String(url), options });
    return new Response('{"status":"1"}', {
      status: 200,
      headers: { 'content-type': 'application/json', 'set-cookie': 'do-not-forward=1' },
    });
  });
  t.after(proxy.close);

  const valid = await fetch(`${proxy.url}/_AMapService/v3/place/text?key=configured-web-key&keywords=tea`);
  assert.equal(valid.status, 200);
  assert.equal(valid.headers.get('set-cookie'), null);
  assert.equal(targets.length, 1);
  const forwarded = new URL(targets[0].url);
  assert.equal(forwarded.origin, 'https://restapi.amap.com');
  assert.equal(forwarded.pathname, '/v3/place/text');
  assert.equal(forwarded.searchParams.get('key'), 'configured-web-key');
  assert.equal(forwarded.searchParams.get('jscode'), 'server-only-jscode');
  assert.deepEqual(targets[0].options.headers, { Accept: '*/*' });
  assert.equal(targets[0].options.redirect, 'error');

  assert.equal((await fetch(`${proxy.url}/_AMapService/v3/place/text?key=attacker-key`)).status, 403);
  assert.equal((await fetch(`${proxy.url}/_AMapService/v3/place/text`)).status, 403);
  assert.equal((await fetch(`${proxy.url}/_AMapService/v3/ip?key=configured-web-key`)).status, 404);
  assert.equal((await fetch(`${proxy.url}/_AMapService/v4/map/styles?key=configured-web-key`)).status, 200);
  assert.equal(new URL(targets.at(-1).url).origin, 'https://webapi.amap.com');
  assert.equal((await fetch(`${proxy.url}/_AMapService/v4/direction/bicycling?key=configured-web-key`)).status, 200);
  assert.equal(new URL(targets.at(-1).url).pathname, '/v4/direction/bicycling');
  assert.equal((await fetch(`${proxy.url}/_AMapService/v3/log/init?key=configured-web-key`)).status, 200);
  assert.equal(new URL(targets.at(-1).url).pathname, '/v3/log/init');
  assert.equal(targets.length, 4);
});

test('proxy rejects mutation methods and hides upstream failures', async (t) => {
  const proxy = await startProxy(async () => { throw new Error('secret provider failure'); });
  t.after(proxy.close);
  assert.equal((await fetch(`${proxy.url}/_AMapService/v3/place/text`, { method: 'POST' })).status, 405);
  const response = await fetch(`${proxy.url}/_AMapService/v3/place/text?key=configured-web-key`);
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: '地图服务暂时不可用' });
});

test('proxy safely converts provider JSON into JSONP for SDK callbacks', async (t) => {
  const targets = [];
  const proxy = await startProxy(async (url) => {
    targets.push(new URL(url));
    return new Response(JSON.stringify({ status: '1', pois: [{ name: '</script>\u2028safe' }] }), {
      headers: { 'content-type': 'application/json;charset=UTF-8' },
    });
  });
  t.after(proxy.close);

  const callback = 'jsonp_12345_1234567890123_';
  const response = await fetch(`${proxy.url}/_AMapService/v3/place/text?key=configured-web-key&callback=${callback}`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^application\/javascript/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(targets[0].searchParams.has('callback'), false);
  assert.equal(await response.text(), `${callback}({"status":"1","pois":[{"name":"\\u003c/script>\\u2028safe"}]});`);

  assert.equal((await fetch(`${proxy.url}/_AMapService/v3/place/text?key=configured-web-key&callback=alert(1)//`)).status, 400);
  assert.equal((await fetch(`${proxy.url}/_AMapService/v3/place/text?key=configured-web-key&callback=one&callback=two`)).status, 400);
  assert.equal(targets.length, 1);
});

test('proxy rejects malformed provider JSON instead of emitting executable script', async (t) => {
  const proxy = await startProxy(async () => new Response('not-json', {
    headers: { 'content-type': 'application/json' },
  }));
  t.after(proxy.close);
  const response = await fetch(`${proxy.url}/_AMapService/v3/place/text?key=configured-web-key&callback=jsonp_12345_1234567890123_`);
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: '地图服务暂时不可用' });
});
