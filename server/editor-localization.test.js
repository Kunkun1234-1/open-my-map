import assert from 'node:assert/strict';
import test from 'node:test';
import { en } from '../src/i18n/en.js';
import { zh } from '../src/i18n/zh.js';
import { mapErrorMessage } from '../src/i18n/map-errors.js';
import { formatDate, parseImportFile } from '../src/utils.js';

test('both editor languages expose the same controls and named substitutions', () => {
  const placeholders = value => (value.match(/\{\w+\}/g) || []).sort();
  for (const section of ['editor', 'media', 'placeSearch']) {
    assert.deepEqual(Object.keys(en[section]).sort(), Object.keys(zh[section]).sort());
    for (const key of Object.keys(en[section])) {
      assert.deepEqual(placeholders(en[section][key]), placeholders(zh[section][key]), key);
      assert.doesNotMatch(en[section][key], /\p{Script=Han}/u);
    }
  }
});

test('imported names keep the author’s text and use localized defaults for unnamed rows', async () => {
  const csv = new File(['lat,lng,name\n31,121,茶馆\n32,119,'], 'places.csv');
  assert.deepEqual((await parseImportFile(csv, 'en')).map(row => row.name), ['茶馆', 'Imported place 2']);
  assert.deepEqual((await parseImportFile(csv, 'zh')).map(row => row.name), ['茶馆', '导入地点 2']);
  assert.match(formatDate('2026-11-02T12:00:00Z', 'en'), /Nov/);
});

test('map errors keep the user’s column name in both languages', () => {
  const body = { error: '“名称”是保留列名' };
  assert.equal(mapErrorMessage('/api/layers/1', body, 400, 'en'), '“名称” is a reserved column name.');
  assert.equal(mapErrorMessage('/api/layers/1', body, 400, 'zh-CN'), body.error);
});
