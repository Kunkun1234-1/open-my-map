import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { AMAP_CONFIGURED } from '../../amap.js';
import AmapMap from '../AmapMap.jsx';
import { viewportPadding } from '../map-engine-utils.js';
import RouteSketch, { Landmark } from './RouteSketch.jsx';
import { frameRoute, historyLayers, placeCallouts } from './history-view.js';
import './history-map.css';

export function Annotations({ controller, map, selectedId, onSelect, trace = false }) {
  const host = useRef(null);
  const [{ labels, shapes }, setProjection] = useState({ labels: [], shapes: [] });
  const Tag = onSelect ? 'button' : 'span';
  useLayoutEffect(() => {
    if (!controller) return;
    const events = map.layers.flatMap(layer => layer.visible ? layer.features.filter(f => f.record) : []);
    const paths = trace ? historyLayers(map.layers).flatMap(layer => layer.visible ? layer.features : []) : [];
    function update() {
      const { clientWidth: width, clientHeight: height } = host.current;
      if (!width || !height) return;
      const points = events.flatMap(event => {
        const pos = controller.project(event.geometry.coordinates);
        return pos ? [{ event, id: event.id, x: pos.x, y: pos.y }] : [];
      });
      const shapes = paths.map(feature => {
        const { coordinates } = feature.geometry;
        const ring = feature.type === 'Polygon' ? coordinates[0] : coordinates;
        const path = ring.flatMap(coord => {
          const pos = controller.project(coord);
          return pos ? [[pos.x, pos.y]] : [];
        }).join(' ');
        return { feature, path };
      });
      const [top, bottom, left, right] = trace ? viewportPadding(host.current) : [0, 0, 0, 0];
      const available = width - left - right;
      const clearance = !trace && !onSelect ? (width < 540 ? 189 : 144) : 0;
      const local = points.map(p => ({ ...p, x: p.x - left, y: p.y - top }));
      const layout = placeCallouts(local, available, height - top - bottom, available < 790, clearance);
      const labels = layout.map(p => ({ ...p, x: p.x + left, y: p.y + top, left: p.left + left, top: p.top + top }));
      setProjection({ labels, shapes });
    }
    update();
    return controller.watchProjection(update);
  }, [controller, map, trace, onSelect]);
  return <div className="history-labels" ref={host}>
    <svg width="100%" height="100%" aria-hidden="true">
      {shapes.map(({ feature, path }) => <polyline key={feature.id} points={path} stroke={feature.style.color}
        strokeWidth="4" strokeDasharray="9 5" fill={feature.type === 'Polygon' ? feature.style.color : 'none'} fillOpacity=".16"/>)}
      {labels.map(({ x, y, left, top, event, id }) => {
        const active = selectedId === id;
        const color = event.style.color;
        return <g key={id} stroke={color} strokeWidth={active ? 2.5 : 1.6}>
          <path d={`M${x} ${y} L${left} ${top < y ? top + 42 : top - 18} V${top}`} fill="none" />
          {active && <circle cx={x} cy={y} r="14" fill={color} opacity=".22" />}
          <circle cx={x} cy={y} r={active ? 8 : 5} fill="#fffdf1" />
          <circle cx={x} cy={y} r="2" fill={color} />
        </g>;
      })}
    </svg>
    {labels.map(({ left, top, size, id, event }) =>
      <Tag className="guide-stop" key={id}
        {...(onSelect && { type: 'button', 'aria-label': event.name, 'aria-pressed': selectedId === id, onClick: () => onSelect(event) })}
        style={{ left, top, width: size, '--pin': event.style.color }}>
        <Landmark year={id} /><span><b>{id}</b> <em>{event.record.place}</em></span>
      </Tag>)}
  </div>;
}

export default function HistoryMap({ map, lang, selectedId, onSelect, extent, focus, children }) {
  const [controller, setController] = useState(null);
  const host = useRef(null);
  const text = (zh, en) => lang === 'en' ? en : zh;
  const [base, setBase] = useState(map.base_map);
  const background = useMemo(() => ({ ...map, base_map: base, layers: historyLayers(map.layers) }), [map, base]);

  useLayoutEffect(() => {
    if (!controller) return;
    function frame() {
      controller.resize();
      if (focus) controller.setView(focus, 14, { immediate: true });
      else frameRoute(controller, extent, host.current);
    }
    const observer = new ResizeObserver(frame);
    observer.observe(host.current);
    return () => observer.disconnect();
  }, [controller, extent, focus, map]);

  return <div ref={host} className="history-map" role="group" aria-label={text('深南大道交互地图', 'Interactive Shennan map')}>
    {AMAP_CONFIGURED && <AmapMap className="history-canvas" mapData={background}
      onReady={setController} scrollWheel={false} poiEnabled={false} basemapHotspots={false}
      onFeatureSelect={onSelect} />}
    <div className="history-offline">
      <RouteSketch map={map} lang={lang} atlas local={!map.layers[1].visible} selectedId={selectedId} onSelect={onSelect} />
      <span>{text('高德底图不可用，当前为手绘示意图', 'AMap unavailable · showing an illustration')}</span>
    </div>
    {controller && <>
      <Annotations controller={controller} map={map} selectedId={selectedId} onSelect={onSelect} />
      <div className="history-zoom">
        <select aria-label={text('切换底图', 'Change basemap')} value={base} onChange={event => setBase(event.target.value)}>
          <option value="terrain">{text('浅色', 'Light')}</option>
          <option value="standard">{text('标准', 'Standard')}</option>
          <option value="satellite">{text('卫星', 'Satellite')}</option>
        </select>
        <button type="button" onClick={() => frameRoute(controller, extent, host.current)} aria-label={text('回到当前图层全景', 'Fit visible route')}><Maximize2 size={17}/></button>
        <button type="button" onClick={() => controller.zoomIn()} aria-label={text('放大地图', 'Zoom in')}><Plus size={18}/></button>
        <button type="button" onClick={() => controller.zoomOut()} aria-label={text('缩小地图', 'Zoom out')}><Minus size={18}/></button>
      </div>
    </>}
    <a className="history-credit" target="_blank" rel="noreferrer" href="https://www.openstreetmap.org/copyright">
      {text('现今道路线位', 'Modern alignment')} © OpenStreetMap contributors
    </a>
    {children}
  </div>;
}
