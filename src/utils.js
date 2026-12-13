import { validImportGeometry } from '../shared/import-geometry.js';
import Papa from 'papaparse';
import { MARKER_ICON_IDS } from './components/marker-icons.js';
import { normalizeLineDirection } from './components/editor/line-direction.js';
import { kml, gpx } from '@tmcw/togeojson';
import { normalizeBaseMapKey } from '../shared/base-map.js';
import { layerCsv, layersCsv, layerCustomGeoJsonProperties } from './table-data.js';

export const AMAP_PROVIDER = '高德地图';

const BASE_MAP_PREVIEWS = {
  standard: {
    backgroundColor: '#dfead9',
    backgroundImage: 'linear-gradient(26deg, transparent 43%, rgba(255,255,255,.95) 44% 49%, #b7c9ad 50% 51%, transparent 52%), linear-gradient(112deg, transparent 41%, #f7d7a0 42% 47%, transparent 48%), linear-gradient(165deg, transparent 35%, #b8d5ea 36% 43%, transparent 44%)',
  },
  satellite: {
    backgroundColor: '#233b32',
    backgroundImage: 'linear-gradient(24deg, transparent 44%, rgba(226,218,178,.88) 45% 48%, transparent 49%), radial-gradient(circle at 24% 28%, #3d6650 0 15%, transparent 16%), radial-gradient(circle at 70% 66%, #506744 0 21%, transparent 22%), linear-gradient(145deg, #152b35, #49613f)',
  },
  terrain: {
    backgroundColor: '#edf0ed',
    backgroundImage: 'linear-gradient(32deg, transparent 40%, #fff 41% 48%, #cbd3d1 49% 50%, transparent 51%), linear-gradient(145deg, transparent 36%, #d3e4ea 37% 44%, transparent 45%), radial-gradient(ellipse at 75% 30%, #dfe8dc 0 22%, transparent 23%)',
  },
  dark: { backgroundColor: '#1a1a1a', '--basemap-road': '#696768', '--basemap-water': '#282828' },
  fresh: { backgroundColor: '#d0dcae', '--basemap-road': '#fffdf0', '--basemap-water': '#e5e9a0' },
  grey: { backgroundColor: '#222d37', '--basemap-road': '#56636e', '--basemap-water': '#060d16' },
  graffiti: { backgroundColor: '#9a7ecf', '--basemap-road': '#4c1f0e', '--basemap-water': '#00c5c6' },
  blue: { backgroundColor: '#002a3e', '--basemap-road': '#12817f', '--basemap-water': '#005e61' },
  wine: { backgroundColor: '#aa7239', '--basemap-road': '#302737', '--basemap-water': '#b12644' },
};

export function baseMapPreviewStyle(baseMapKey) {
  return BASE_MAP_PREVIEWS[normalizeBaseMapKey(baseMapKey)];
}

const colorCycle = ['#1a73e8', '#00897b', '#8e24aa', '#e85d4a', '#f9ab00', '#5f6368'];

function normalizeFeature(feature, index, lang) {
  const geometry = feature.geometry;
  if (!geometry || !['Point', 'LineString', 'Polygon'].includes(geometry.type)) return null;
  const properties = feature.properties || {};
  return {
    name: String(properties.name || properties.Name || properties.title || properties.Title || `${lang === 'en' ? 'Imported feature' : '导入要素'} ${index + 1}`),
    description: String(properties.description || properties.Description || ''),
    geometry,
    style: {
      color: properties.color || colorCycle[index % colorCycle.length],
      fillColor: properties.fillColor || properties.color || colorCycle[index % colorCycle.length],
      fillOpacity: Number(properties.fillOpacity ?? 0.25),
      weight: Number(properties.weight ?? 4),
      ...(geometry.type === 'Point' && MARKER_ICON_IDS.has(properties.icon) ? { icon: properties.icon } : {}),
      ...(geometry.type === 'LineString' && properties.arrowDirection != null
        ? { arrowDirection: normalizeLineDirection(properties.arrowDirection) } : {}),
    },
  };
}

const builtIn = new Set(['id', 'layer', 'name', 'Name', 'title', 'Title', 'description', 'Description',
  'color', 'fillColor', 'fillOpacity', 'weight', 'icon', 'arrowDirection']);
const csvFields = new Set(['name', 'description', '名称', '说明', 'type', 'geometry', 'longitude', 'latitude', 'layer']);

function csvFeature(row, index, lang) {
  const rawLat = row.latitude ?? row.lat ?? row.纬度;
  const rawLng = row.longitude ?? row.lng ?? row.lon ?? row.经度;
  let geometry;
  if (row.geometry?.trim()) {
    try { geometry = JSON.parse(row.geometry); } catch { return null; }
  } else if (rawLat?.trim() && rawLng?.trim() && (!row.type || row.type === 'Point')) {
    geometry = { type: 'Point', coordinates: [Number(rawLng), Number(rawLat)] };
  }
  const name = row.name || row.title || row.名称 || `${lang === 'en' ? 'Imported place' : '导入地点'} ${index + 1}`;
  return { geometry, properties: { ...row, name, description: row.description || row.说明 || row.地址 || '' } };
}

export async function previewImportFile(file, lang = 'zh') {
  const text = await file.text();
  const extension = file.name.split('.').pop().toLowerCase();
  const csv = extension === 'csv' || extension === 'tsv';
  let geojson;
  if (csv) {
    const parsed = Papa.parse(text, { header: true, skipEmptyLines: 'greedy', delimiter: extension === 'tsv' ? '\t' : '' });
    if (parsed.errors.some(error => error.code !== 'UndetectableDelimiter')) throw new Error(parsed.errors[0].message);
    geojson = { type: 'FeatureCollection', features: parsed.data.map((row, i) => csvFeature(row, i, lang)) };
  } else if (extension === 'kml' || extension === 'gpx') {
    const xml = new DOMParser().parseFromString(text, 'text/xml');
    if (xml.querySelector('parsererror')) throw new Error(lang === 'en' ? 'Invalid XML' : 'XML 文件格式有误');
    geojson = extension === 'kml' ? kml(xml) : gpx(xml);
  } else {
    geojson = JSON.parse(text);
  }
  const schema = geojson?.mapStoriesLayers;
  const groups = new Map();
  function group(key, name, fields = []) {
    if (!groups.has(key)) groups.set(key, { name, fields: new Set(fields), features: [] });
    return groups.get(key);
  }
  if (Array.isArray(schema)) schema.forEach((layer, i) => group(i, layer.name, layer.fields));
  const raw = geojson?.type === 'FeatureCollection' ? geojson.features : geojson?.type === 'Feature' ? [geojson] : [];
  let skipped = 0;
  const counts = { Point: 0, LineString: 0, Polygon: 0 };
  raw.forEach((item, i) => {
    if (!validImportGeometry(item?.geometry)) { skipped++; return; }
    const props = item.properties || {};
    const ownLayer = Array.isArray(schema) && Number.isInteger(item.mapStoriesLayer) && groups.get(item.mapStoriesLayer);
    const name = typeof props.layer === 'string' ? props.layer : '';
    const layer = ownLayer || group(name, name);
    const attributes = Object.create(null);
    const values = ownLayer ? { ...props, ...item.mapStoriesValues } : props;
    for (const [key, value] of Object.entries(values)) {
      if (ownLayer ? !layer.fields.has(key) : (csv ? csvFields : builtIn).has(key)) continue;
      layer.fields.add(key);
      attributes[key] = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
    }
    layer.features.push({ ...normalizeFeature(item, i, lang), attributes });
    counts[item.geometry.type]++;
  });
  return { groups: [...groups.values()].map(layer => ({ ...layer, fields: [...layer.fields] })), counts, skipped };
}

export async function parseImportFile(file, lang = 'zh') {
  return (await previewImportFile(file, lang)).groups.flatMap(layer => layer.features);
}

export function mapToGeoJson(map) {
  return {
    type: 'FeatureCollection',
    name: map.name,
    mapStoriesLayers: map.layers.map(layer => ({ name: layer.name, fields: (layer.columns || []).map(column => column.name) })),
    features: map.layers.flatMap((layer, index) => layer.features.map((feature) => ({
      mapStoriesLayer: index,
      mapStoriesValues: Object.fromEntries(Object.entries(layerCustomGeoJsonProperties(layer, feature))
        .filter(([name]) => builtIn.has(name) || Object.hasOwn(feature.style || {}, name))),
      type: 'Feature',
      geometry: feature.geometry,
      properties: layerCustomGeoJsonProperties(layer, feature, {
        id: feature.id,
        name: feature.name,
        description: feature.description,
        layer: layer.name,
        ...feature.style,
      }),
    }))),
  };
}

export function downloadFile(filename, content, type = 'application/json') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function exportGeoJson(map) {
  downloadFile(`${map.name}.geojson`, JSON.stringify(mapToGeoJson(map), null, 2), 'application/geo+json');
}

export function exportCsv(layer) {
  downloadFile(`${layer.name}.csv`, `\uFEFF${layerCsv(layer)}`, 'text/csv;charset=utf-8');
}

export function exportMapCsv(map) {
  downloadFile(`${map.name}.csv`, `\uFEFF${layersCsv(map.layers)}`, 'text/csv;charset=utf-8');
}

export function exportKml(map) {
  const placemarks = map.layers.flatMap((layer) => layer.features.map((feature) => {
    const escapedName = feature.name.replace(/[<>&]/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[char]));
    let geometry;
    if (feature.type === 'Point') {
      geometry = `<Point><coordinates>${feature.geometry.coordinates.join(',')}</coordinates></Point>`;
    } else if (feature.type === 'LineString') {
      geometry = `<LineString><coordinates>${feature.geometry.coordinates.map((point) => point.join(',')).join(' ')}</coordinates></LineString>`;
    } else {
      geometry = `<Polygon><outerBoundaryIs><LinearRing><coordinates>${feature.geometry.coordinates[0].map((point) => point.join(',')).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
    }
    return `<Placemark><name>${escapedName}</name><description>${feature.description || ''}</description>${geometry}</Placemark>`;
  })).join('');
  const kmlText = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${map.name}</name>${placemarks}</Document></kml>`;
  downloadFile(`${map.name}.kml`, kmlText, 'application/vnd.google-earth.kml+xml');
}

export function formatDate(value, lang = 'zh') {
  if (!value) return '—';
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

export function distanceMeters(points) {
  const radius = 6371000;
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const [lng1, lat1] = points[i - 1];
    const [lng2, lat2] = points[i];
    const p1 = lat1 * Math.PI / 180;
    const p2 = lat2 * Math.PI / 180;
    const dp = (lat2 - lat1) * Math.PI / 180;
    const dl = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    total += radius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  return total;
}
