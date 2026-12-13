import Papa from 'papaparse';

const CUSTOM_FIELD_PREFIX = 'data:';
const CUSTOM_COLUMN_ID = /^col_[A-Za-z0-9_-]+$/;

export function tableCustomFieldId(field) {
  if (typeof field !== 'string' || !field.startsWith(CUSTOM_FIELD_PREFIX)) return null;
  const id = field.slice(CUSTOM_FIELD_PREFIX.length);
  return CUSTOM_COLUMN_ID.test(id) ? id : null;
}

export function tableFieldValue(feature, field) {
  if (field === 'name' || field === 'description') return String(feature?.[field] ?? '');
  const columnId = tableCustomFieldId(field);
  if (!columnId) return '';
  return String(feature?.properties?.[columnId] ?? '');
}

function customColumns(layer) {
  return Array.isArray(layer?.columns)
    ? layer.columns.filter((column) => tableCustomFieldId(`data:${column?.id}`))
    : [];
}

export function layerCsv(layer) {
  return layersCsv([layer], false);
}

export function layersCsv(layers, includeLayer = true) {
  const names = [...new Set(layers.flatMap(layer => customColumns(layer).map(column => column.name)))];
  const fields = [...(includeLayer ? ['layer'] : []), 'name', 'description', ...names, 'type', 'longitude', 'latitude', 'geometry'];
  const data = layers.flatMap(layer => {
    const ids = new Map(customColumns(layer).map(column => [column.name, column.id]));
    return (layer.features || []).map(feature => {
      const geometry = feature.geometry;
      const coords = geometry?.type === 'Point' ? geometry.coordinates : [];
      return [...(includeLayer ? [layer.name] : []), tableFieldValue(feature, 'name'), tableFieldValue(feature, 'description'),
        ...names.map(name => ids.has(name) ? tableFieldValue(feature, `data:${ids.get(name)}`) : ''),
        feature.type ?? geometry?.type ?? '', coords[0] ?? '', coords[1] ?? '', JSON.stringify(geometry ?? null)];
    });
  });
  return Papa.unparse({ fields, data });
}

export function layerCustomGeoJsonProperties(layer, feature, reserved = {}) {
  const properties = { ...reserved };
  for (const column of customColumns(layer)) {
    const name = String(column.name ?? '');
    if (!name || Object.hasOwn(properties, name)) continue;
    properties[name] = tableFieldValue(feature, `data:${column.id}`);
  }
  return properties;
}
