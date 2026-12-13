function position(value) {
  return Array.isArray(value) && value.length >= 2 && value.every(Number.isFinite)
    && Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90;
}

export function validImportGeometry(geometry) {
  const coords = geometry?.coordinates;
  if (geometry?.type === 'Point') return position(coords);
  if (!Array.isArray(coords)) return false;
  if (geometry.type === 'LineString') return coords.length >= 2 && coords.every(position);
  if (geometry.type !== 'Polygon' || !coords.length) return false;
  return coords.every(ring => Array.isArray(ring) && ring.length >= 4 && ring.every(position)
    && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]);
}
