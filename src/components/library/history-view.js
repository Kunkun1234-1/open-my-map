// Spread only the callouts. The anchors stay at the coordinates projected by AMap.
export function placeCallouts(points, width, height, compact, clearance = 0) {
  const visible = points.filter(p => p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height);
  const above = new Set([1993, 1992, 1985, 1980, 1987]);
  const north = visible.filter(p => above.has(p.id));
  const south = visible.filter(p => !above.has(p.id));
  const result = [];
  for (const row of [north, south]) {
    if (!row.length) continue;
    row.sort((a, b) => a.x - b.x);
    const spacing = Math.min(compact ? 96 : 143, (width - 16) / row.length);
    let last = 8 - spacing / 2;
    const level = row === north ? -1 : 1;
    row.forEach((point, i) => {
      const right = width - 8 - (row.length - i - .5) * spacing;
      const left = Math.min(right, Math.max(last + spacing, point.x));
      last = left;
      const margin = compact ? 45 : 58;
      const freeTop = margin + (left < 235 || left > width - 160 ? 55 : 15);
      const top = Math.min(height - margin - 15, Math.max(clearance, freeTop, point.y + level * (compact ? 97 : 118)));
      result.push({ ...point, left, top, size: spacing - 5 });
    });
  }
  return result;
}

// Only change the display copy. The later feature retains the entire road when
// viewed alone or exported, and the earlier stroke stays legible in comparison.
export function historyLayers(layers, withPins = false) {
  const early = layers[0].features.find(f => f.type === 'LineString');
  const overlap = early && layers.every(layer => layer.visible);
  return layers.map((layer, index) => ({
    ...layer,
    features: layer.features.filter(f => withPins || f.type !== 'Point').map(f => {
      if (f.type !== 'LineString') return f;
      const coordinates = overlap && index === 1
        ? f.geometry.coordinates.slice(early.geometry.coordinates.length - 1) : f.geometry.coordinates;
      return {
        ...f, geometry: { ...f.geometry, coordinates },
        style: { ...f.style, weight: 7, opacity: 1, isOutline: true, borderWeight: 2, outlineColor: '#fffdf2' },
      };
    }),
  }));
}

// Fit the full reference line at fractional zoom. Integer zoom leaves up to
// half the example canvas unused, making the short eastern section unreadable.
export function frameRoute(controller, extent, host, padding = [0, 0, 0, 0]) {
  const { clientWidth: width, clientHeight: height } = host;
  if (width < 1 || height < 1) return;
  const x = extent.map(p => p[0]);
  const y = extent.map(p => p[1]);
  const centre = [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...y) + Math.max(...y)) / 2];
  const spanX = Math.max(...x) - Math.min(...x);
  const cos = Math.cos(centre[1] * Math.PI / 180);
  const spanY = (Math.max(...y) - Math.min(...y)) / cos;
  const [top, bottom, left, right] = padding;
  const scale = Math.min((width - left - right) * .82 / spanX, (height - top - bottom) * .48 / spanY);
  const zoom = Math.min(15, Math.log2(360 * scale / 256));
  const degreesPerPixel = 360 / (256 * 2 ** zoom);
  centre[0] += (right - left) / 2 * degreesPerPixel;
  centre[1] += (top - bottom) / 2 * degreesPerPixel * cos;
  controller.setView(centre, zoom, { immediate: true });
}
