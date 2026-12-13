import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { MARKER_ICON_IDS } from '../src/components/marker-icons.js';
import { guideSteps, lessonFor, lessonReference, sceneMap, shennanMap } from '../src/components/library/shennan-guide.js';
import { mapToGeoJson, parseImportFile } from '../src/utils.js';
import { toDisplayLngLat } from '../src/amap.js';
import { historyLayers, placeCallouts } from '../src/components/library/history-view.js';
import { sharedMapLayers } from '../src/components/shared-map-utils.js';

test('the two periods each hold four dated events, a road and a district', () => {
  for (const lang of ['zh', 'en']) {
    const map = shennanMap(lang);
    assert.deepEqual(map.layers.map(layer => layer.period), ['1979–1987', '1988–1995']);
    assert.deepEqual(map.layers.map(layer => layer.length), ['6.8', '25.6']);
    const ids = map.layers.flatMap(layer => layer.features.map(f => f.id));
    assert.equal(new Set(ids).size, 12);
    const [a, b] = map.layers;
    assert.deepEqual(a.features.slice(0, 4).map(f => f.id), [1980, 1982, 1985, 1987]);
    assert.deepEqual(b.features.slice(0, 4).map(f => f.id), [1989, 1992, 1993, 1995]);
    for (const layer of map.layers) {
      const area = layer.features.find(f => f.type === 'Polygon');
      const [ring] = area.geometry.coordinates;
      assert.deepEqual(ring[0], ring.at(-1));
      assert.equal(area.style.fillColor, layer.color);
      for (const feature of layer.features) {
        assert.match(feature.properties.col_source, /^https:\/\//);
        assert.equal(feature.properties.col_period, layer.period);
      }
    }
    const [early, late] = map.layers.map(layer => layer.features.find(f => f.type === 'LineString').geometry.coordinates);
    assert.deepEqual(late.slice(0, early.length), early);
    assert.ok(late.every((point, i) => !i || point[0] < late[i - 1][0]));
    const [west, north] = toDisplayLngLat(...late.at(-1));
    assert.ok(Math.abs(west - 113.9204) < .0004 && Math.abs(north - 22.5404) < .0004);
    assert.ok(Math.abs(early.at(-1)[0] - a.features[2].geometry.coordinates[0]) < .00001);
    for (const point of [a.features[1], a.features[3], b.features[1]]) {
      const [x, y] = point.geometry.coordinates;
      const i = late.findIndex(coord => coord[0] <= x);
      const [x0, y0] = late[i - 1];
      const [x1, y1] = late[i];
      assert.ok(Math.abs(y0 + (y1 - y0) * (x - x0) / (x1 - x0) - y) < .00006, point.name);
    }
    for (const [first, second] of [[true, false], [false, true], [true, true], [false, false]]) {
      const shown = sharedMapLayers(map.layers, '', { 1: first, 2: second }).filter(layer => layer.visible);
      assert.deepEqual(shown.flatMap(layer => layer.features.map(f => f.id)), [...(first ? ids.slice(0, 6) : []), ...(second ? ids.slice(6) : [])]);
    }
  }
});

test('each event has a separately dated photo, source, credit and two annotations', () => {
  for (const lang of ['zh', 'en']) {
    const events = shennanMap(lang).layers.flatMap(layer => layer.features.filter(f => f.type === 'Point'));
    assert.equal(events.length, 8);
    assert.equal(events[0].record.date, '1981');
    assert.equal(events[2].record.date, '1984');
    assert.equal(events[5].record.date, '1983');
    assert.doesNotMatch(events[6].record.date, /\d{4}/);
    assert.equal(new Set(events.map(f => f.attachments[0].url)).size, 8);
    for (const event of events) {
      const { record, attachments } = event;
      assert.equal(record.year, event.id);
      assert.ok(MARKER_ICON_IDS.has(event.style.icon));
      for (const file of [...attachments, record.document].filter(Boolean)) {
        assert.ok(existsSync(new URL('../public' + file.url, import.meta.url)));
      }
      const [photo] = attachments;
      assert.ok(photo.original_name.includes(record.date));
      assert.ok(photo.original_name.includes(record.credit));
      assert.equal(event.detail_blocks[1].images[0].attachmentId, photo.id);
      assert.match(record.photoSource, /^https:\/\//);
      assert.equal(record.marks.length, 2);
      for (const { x, y, name, note } of record.marks) {
        assert.ok(x > 0 && x < 100 && y > 0 && y < 100 && name && note);
      }
    }
  }
});

test('seeking in either direction never leaks later records or changes the source map', () => {
  const steps = guideSteps('zh');
  const scenes = items => items.map(item => item.actions.map(action => action.scene));
  assert.deepEqual(scenes(steps), scenes(guideSteps('en')));
  const map = shennanMap('zh');
  const expected = {
    selected: [0, 0], cai: [0, 0], shangbu: [1, 0], hotel: [2, 0], rail: [3, 0], pins: [4, 0],
    vertices: [4, 0], saveLine: [5, 0], second: [5, 0], extend: [5, 4], outline: [5, 5], saveArea: [5, 6],
    tint: [6, 6], compare: [6, 6], copy: [6, 6],
  };
  for (const [scene, counts] of Object.entries(expected).reverse()) {
    const chapter = steps.findIndex(item => item.actions.some(action => action.scene === scene));
    assert.notEqual(chapter, -1);
    const shown = sceneMap(map, scene, chapter);
    assert.deepEqual(shown.layers.map(layer => layer.features.length), counts);
    assert.equal(shown.layers[0].visible, scene !== 'compare');
  }
  assert.deepEqual(map, shennanMap('zh'));
});

test('both per-period files and the complete GeoJSON retain geometry, dates and source links', async () => {
  for (const lang of ['zh', 'en']) {
    const map = shennanMap(lang);
    for (const layers of [map.layers, [map.layers[0]], [map.layers[1]]]) {
      const exported = mapToGeoJson({ ...map, layers });
      const file = new File([JSON.stringify(exported)], 'shennan.geojson');
      const features = await parseImportFile(file, lang);
      const originals = layers.flatMap(layer => layer.features);
      assert.equal(features.length, originals.length);
      for (const [i, feature] of features.entries()) {
        const original = originals[i];
        const { properties } = exported.features[i];
        assert.ok(properties.layer.includes(properties.period));
        if (original.record) {
          for (const key of ['source', 'date', 'credit', 'photoSource', 'caption']) assert.equal(properties[key], original.record[key]);
          assert.equal(Number(properties.year), original.id);
        }
        assert.deepEqual(feature.geometry, original.geometry);
        assert.equal(feature.name, original.name);
        assert.equal(feature.description, original.description);
        for (const key of ['icon', 'color', 'fillOpacity', 'weight', 'arrowDirection']) {
          if (key in original.style) assert.equal(feature.style[key], original.style[key]);
        }
      }
    }
  }
});

test('the comparison draws a continuous red/teal road while exports and single periods retain the full alignment', () => {
  const original = shennanMap('zh');
  const road = layer => layer.features.find(f => f.type === 'LineString').geometry.coordinates;
  const [early, late] = historyLayers(original.layers);
  assert.deepEqual(road(early).at(-1), road(late)[0]);
  assert.deepEqual([...road(early), ...road(late).slice(1)], road(original.layers[1]));
  const onlyLate = historyLayers(sharedMapLayers(original.layers, '', { 1: false }));
  assert.deepEqual(road(onlyLate[1]), road(original.layers[1]));
  assert.deepEqual(original, shennanMap('zh'));
});

test('every feature points to a real guide step and the correct image is used across both languages', () => {
  for (const lang of ['zh', 'en']) {
    const map = shennanMap(lang);
    const steps = guideSteps(lang);
    for (const f of map.layers.flatMap(l => l.features)) {
      const scene = lessonFor(f.id);
      const index = steps.findIndex(step => step.actions.some(a => a.scene === scene));
      assert.ok(index >= 0);
      const ref = lessonReference(map, index, scene, f.id);
      assert.ok(ref.view.layers.some(layer => layer.visible && layer.features.includes(f)));
      if (!f.record) continue;
      assert.equal(ref.event.id, f.id);
      assert.equal(lessonReference(map, 6, 'photo', f.id).event.id, f.id);
      const alt = guideSteps(lang, f)[6];
      assert.deepEqual(alt.actions.map(a => a.scene), ['pencil', 'note', 'photo', 'saveNote']);
      if (f.id !== 1987) assert.ok(alt.actions[2].label.includes(f.record.caption));
    }
    for (const [chapter, step] of steps.entries()) {
      for (const action of step.actions) {
        const { view, event, extent } = lessonReference(map, chapter, action.scene, 1987);
        assert.ok(view.layers.some(layer => layer.visible && layer.features.includes(event)), action.scene);
        assert.ok(extent.length > 1);
      }
    }
    assert.deepEqual(map, shennanMap(lang));
  }
});

test('illustrated callouts spread close neighbours without moving their map anchors', () => {
  for (const width of [310, 660, 1200]) {
    const points = [1982, 1985, 1980, 1987, 1992, 1993, 1995, 1989].map((id, i) => ({ id, x: width - 10 - i, y: 190 }));
    const labels = placeCallouts(points, width, 380, width < 790);
    assert.equal(labels.length, points.length);
    for (const l of labels) {
      assert.equal(l.x, points.find(p => p.id === l.id).x);
      assert.ok(l.left - l.size / 2 > 0 && l.left + l.size / 2 < width);
      assert.ok(labels.every(other => other === l || l.top !== other.top || Math.abs(l.left - other.left) >= l.size));
    }
    assert.deepEqual(placeCallouts([{ id: 1987, x: -15, y: 190 }], width, 380, true), []);
  }
});
