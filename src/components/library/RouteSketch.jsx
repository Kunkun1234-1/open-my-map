import { useId, useLayoutEffect, useRef } from 'react';
import { toDisplayLngLat } from '../../amap.js';

// The eastern section is enlarged so even the two events in Caiwuwei have
// distinct callouts. Symbols and leaders are editorial, not building footprints.
const eastLabels = { 1980: [487, 74], 1982: [310, 279], 1985: [130, 74], 1987: [723, 276] };
const fullLabels = {
  1980: [812, 72], 1982: [758, 278], 1985: [616, 72], 1987: [1024, 72],
  1989: [357, 283], 1992: [324, 72], 1993: [109, 72], 1995: [968, 278],
};

export function Landmark({ year }) {
  const windows = (x, y, rows, cols, gap) => Array.from({ length: rows * cols }, (_, i) =>
    <rect key={i} x={x + i % cols * gap} y={y + Math.floor(i / cols) * gap} width="2.8" height="2.6" fill="currentColor" stroke="none" />);
  const art = {
    1980: <><path d="M5 39V24L21 12l17 12v15zm33 0V19h27v20M1 26l20-16 21 16m-7-8h34v3H39M14 39V27h9v12" />
      {windows(28, 27, 2, 1, 5)}{windows(44, 25, 2, 4, 5)}<path d="m48 18V5m-6 3h12M0 13Q26 20 48 9" fill="none" /></>,
    1982: <><path d="M6 39V25l14-8v8l13-8v8l12-8v22zM50 39l2-34h6l2 34zM52 11h6m-6 4h6M13 39v-9h7v9" />
      {windows(25, 30, 1, 4, 5)}<path d="M55 4q6-6 14 0M21 15V9h6v9" fill="none" /></>,
    1985: <><path d="M15 39V9Q33 0 50 8l8 5v26zM23 6V3h19v3M50 8v31M9 39v-5h37v5M57 26h9v13" />
      {[12,16,20,24,28,32].map(y => <path key={y} d={`M15 ${y}q18-7 35-1l8 4`} fill="none" />)}</>,
    1987: <><path d="M1 22h70v4H1zM10 26h5v13h-5zm45 0h5v13h-5zM4 20V9h25v11zm28 0V9h20l8 6v5zM51 10v6h8M23 39l8-11m16 11-7-11" />
      {windows(7,12,1,4,5)}{windows(35,12,1,3,5)}<path d="m11 8 6-5 6 5m11 31 1-5m1-3 1-2" /></>,
    1989: <><path d="M10 39V18h52v21H51V24H21v15ZM5 18Q18 16 22 7h27q5 9 18 11zM1 15Q17 14 20 5h32q5 9 19 10M27 39V24h18v15M18 32h-7m50 0H51M31 8l-5 8m10-8v8m5-8 5 8" /></>,
    1992: <><path d="M4 39 36 21l31 18M31 39l5-18 7 18M17 30V6h4v22M6 10h51L21 4 6 7zm46 0v12h-5v-5h9v5h-4M17 12l4 5-4 4 4 5" />
      <path d="M2 32V19h10v13m46 1V25h9v9" /></>,
    1993: <><path d="M4 39V19h5v5h7v-5h6v5h28v-5h6v5h7v-5h5v20H45V33a9 9 0 0 0-18 0v6zM21 22V12h30v10M16 12q9-1 12-8h16q4 7 12 8zM9 29h10m36 0h9" />{windows(25,15,1,5,5)}</>,
    1995: <><path d="M24 39V13h4V8h3V1m11 0v7h3v5h3v26M31 8h11M24 13h24M33 9v30m6-30v30M7 39V24h13v15m33 0V19h10v20" />
      {windows(27,16,5,1,4)}{windows(42,16,5,1,4)}{windows(10,27,2,2,5)}{windows(56,22,3,1,5)}</>,
  };
  return <svg viewBox="0 0 72 44" aria-hidden="true" stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round" strokeLinecap="round" fill="#fdf7e7">
    {art[year]}<path d="M2 40h68M8 43h24m13 0h17" />
  </svg>;
}

function Relief({ id, local, detail, lang }) {
  const water = local ? 'M753 0q-85 95-28 178t-13 202' : 'M525 0q28 80 15 118t10 99q8 42-39 103';
  return <>
    <defs>
      <pattern id={id + 'blocks'} width="92" height="61" patternUnits="userSpaceOnUse" patternTransform="rotate(-8)">
        <path d="M1 1h54v29H1zM60 2h24v28H60zM6 35h28v16H6zM44 36h38v17H44z" fill="#a98c60" opacity=".10" stroke="#ad9d7c" />
        <path d="M88 0v61M0 57h92" stroke="#fffefa" strokeWidth="4" />
      </pattern>
      <pattern id={id + 'sea'} width="29" height="12" patternUnits="userSpaceOnUse">
        <path d="M0 7Q7 3 14 7T29 7" stroke="#46897c" opacity=".19" fill="none" />
      </pattern>
      <pattern id={id + 'grid'} width="100" height="100" patternUnits="userSpaceOnUse">
        <path d="M0 100V0H100" stroke="#847959" opacity=".19" fill="none" strokeDasharray="3 4" />
      </pattern>
      <g id={id + 'grove'} stroke="#53735c" strokeWidth="1.4" fill="#a9b998">
        <path d="M4 23 11 7l8 16zm14-4 7-18 8 18zm14 7 6-15 7 15zM11 22v6m14-10v7m13 0v5" />
      </g>
    </defs>
    <path fill="#d9dfc5" d="M0 0H1200V66Q1128 122 1044 94T889 97Q806 129 682 86T522 94Q410 143 311 95T0 126Z" />
    <g fill="none" stroke="#97a882" opacity=".46">
      {Array.from({ length: 11 }, (_, i) => <path key={i} transform={`translate(${i * -13} ${i * -8})`}
        d="M0 97Q86 132 155 85T311 78T475 92Q515 86 564 51T704 63Q850 139 950 66T1148 68T1400 62" />)}
    </g>
    <path fill={`url(#${id}blocks)`} d={local || detail
      ? 'M0 95 220 72 426 126 611 95 773 131 1055 47 1200 93V349L905 302 640 350 428 301 0 341Z'
      : 'M14 135 207 110 350 166 544 132 637 96 787 123 969 81 1200 140V317L835 288 742 325 550 259 306 264 116 234 0 306Z'} />
    {(!local || detail) && <>
      <path id={id + 'bay'} fill="#c4ddd5" d="M-8 316Q150 362 263 302T478 295Q546 332 630 293L532 402H-8Z" />
      <use href={`#${id}bay`} style={{ fill: `url(#${id}sea)` }} />
      <text x="196" y="357" fontSize="17" letterSpacing="5" fill="#477b78">{lang === 'en' ? 'Shenzhen Bay' : '深圳湾'}</text>
    </>}
    {!detail && <>
      <path d={water} fill="none" stroke="#8bb5af" strokeWidth="6" />
      <path d={local ? 'M0 368Q86 329 241 358T544 322Q604 286 711 325T913 315T1200 241' : 'M650 371Q839 278 918 336T1104 274T1200 260'}
        stroke="#94bfb9" fill="none" strokeWidth="10" />
      <g stroke="#fcfaf2" strokeWidth="5" fill="none">
        <path d="M81 99 101 313M153 88 182 302M262 97 229 285M430 80 459 259M661 76 627 307M851 80 866 305M941 74 984 316M1069 77 1086 274M0 252 224 215 418 247 591 236 784 255 1045 217 1200 229" />
        <path d="M0 148 179 117 359 156 540 125 784 135 1040 101 1200 120" strokeWidth="3" />
      </g>
    </>}
    <rect width="1200" height="380" fill={`url(#${id}grid)`} />
    {[[222,90],[479,46],[455,247],[1127,60],[26,228],[900,19]].map(([x,y]) =>
      <use key={x} href={`#${id}grove`} x={x} y={y} opacity=".72" />)}
    <g transform="translate(1156 48)" fill="#516552">
      <path d="M0-14l-9 29 9-5 9 5z" /><path fill="#fffcf2" d="M0-9V8l6 4Z" />
      <text x="0" y="-21" fontSize="14" textAnchor="middle">N</text>
    </g>
  </>;
}

export default function RouteSketch({ map, lang, detail = false, draft = [], polygon = false, onSelect, selectedId, atlas = false, local = false }) {
  const id = useId().replace(/:/g, '');
  const scroll = useRef(null);
  const project = coordinates => {
    const [lng, lat] = toDisplayLngLat(...coordinates);
    if (detail) return [600 + (lng - 113.987) * 52600, 164 - (lat - 22.531) * 18300];
    const x = local ? 110 + (lng - 114.0813) * 15000 : 690 + (lng - 114.0813) * (lng > 114.0813 ? 6500 : 3890);
    return [x, 180 - (lat - (local ? 22.541 : 22.539)) * (local ? 6800 : 4850)];
  };
  const path = coordinates => coordinates.map(project).join(' ');
  const features = map.layers.filter(layer => layer.visible).flatMap(layer => layer.features);
  const points = features.filter(feature => feature.type === 'Point' && (!detail || [1989, 1992].includes(feature.id)));
  const lines = features.filter(feature => feature.type === 'LineString').reverse();
  const areas = features.filter(feature => feature.type === 'Polygon');
  const labelPosition = point => detail ? (point.id === 1989 ? [834, 283] : [308, 87])
    : (local ? eastLabels : fullLabels)[point.id];
  const Tag = onSelect ? 'button' : 'span';
  const ink = local ? '#a63c20' : '#106359';
  useLayoutEffect(() => {
    if (!scroll.current) return;
    const panel = scroll.current;
    const current = panel.querySelector('[aria-pressed=true]');
    const x = current ? current.offsetLeft : panel.scrollWidth / 2;
    panel.scrollLeft = x - panel.clientWidth / 2;
  }, [selectedId, local, atlas]);
  return <div ref={scroll} className={`guide-sketch${atlas ? ' atlas-drawing' : ''}${map.base_map === 'terrain' ? ' light' : ''}`}>
    <div className="sketch-sheet">
      <svg viewBox="0 0 1200 380" preserveAspectRatio="none" fill="none" strokeLinejoin="round" aria-hidden="true">
        <Relief id={id} local={local} detail={detail} lang={lang} />
        {areas.map(zone => <polygon key={zone.id} points={path(zone.geometry.coordinates[0])}
          fill={zone.style.fillColor} fillOpacity={zone.style.fillOpacity} stroke={zone.style.color}
          strokeWidth={selectedId === zone.id ? 5 : zone.style.weight} onClick={() => onSelect?.(zone)} />)}
        {lines.map((route, i) => {
          const color = route.style.color;
          const coords = route.geometry.coordinates;
          const compare = lines.length > 1;
          return <g key={route.id} onClick={() => onSelect?.(route)} strokeLinecap="round" stroke={color}>
            <polyline points={path(coords)} stroke="#fffcf0" strokeWidth={compare && !i ? 23 : 15} />
            <polyline points={path(coords)} strokeWidth={compare && !i ? 17 : 10} />
            <polyline points={path(coords)} strokeDasharray="8 7" stroke="#fffbda" strokeWidth="1.2" />
            {coords.slice(1).map((end, index) => {
              if (index % 3 !== 1 || (compare && !i && index < 9)) return null;
              const [x, y] = project(coords[index]);
              const [u, v] = project(end);
              return <path key={index} transform={`translate(${(x+u)/2} ${(y+v)/2}) rotate(${Math.atan2(v-y,u-x)*180/Math.PI})`}
                d="M-5 -4 1 0 -5 4" stroke="#fffcf0" strokeWidth="2" />;
            })}
          </g>;
        })}
        {points.map(point => {
          const [x, y] = project(point.geometry.coordinates);
          const [u, v] = labelPosition(point);
          const active = point.id === selectedId;
          return <g key={point.id} stroke={point.style.color} strokeWidth={active ? 2.7 : 1.6}>
            <path d={`M${x} ${y}L${u} ${v < y ? y-25 : y+25}V${v}`} />
            {active && <circle cx={x} cy={y} r="16" fill={point.style.color} fillOpacity=".15" stroke="none" />}
            <circle cx={x} cy={y} r={active ? 9 : 6} fill="#fffbed" />
            <circle cx={x} cy={y} r="2" fill={point.style.color} />
          </g>;
        })}
        {draft.length > 0 && <g stroke={ink}>
          {draft.length > 1 && <polyline points={path(draft)} strokeWidth="5" strokeDasharray="8 4" fill={polygon ? ink : 'none'} fillOpacity=".2" />}
          {draft.map(project).map(([x, y], i) => <circle key={i} cx={x} cy={y} r="5" fill="white" strokeWidth="2" />)}
        </g>}
      </svg>
      {points.map(point => {
        const [x, y] = labelPosition(point);
        return <Tag className="guide-stop" key={point.id} style={{ left: x / 12 + '%', top: y / 3.8 + '%', '--pin': point.style.color }}
          {...(onSelect && { type: 'button', 'aria-pressed': selectedId === point.id, onClick: () => onSelect(point) })}>
          <Landmark year={point.id} />
          <span><b>{point.id}</b> {point.record.place}</span>
        </Tag>;
      })}
      {lines.length > 0 && !detail && <span className="sketch-end">{lang === 'en' ? 'Xinxiu' : '新秀立交'}</span>}
      <small>{lang === 'en' ? 'Illustrated map · not to scale' : '历史示意图 · 非等比例'}</small>
    </div>
  </div>;
}
