import { useRef, useState } from 'react';
import {
  Check, ChevronLeft, ChevronRight, Copy, Eye, FolderOpen, ImagePlus, Layers,
  Link2, Map, MapPin, Minus, Pentagon, RotateCcw, Route, ScanLine,
} from 'lucide-react';
import { BASE_MAP_FEATURES, BASE_MAPS } from '../../../shared/base-map.js';
import { baseMapPreviewStyle } from '../../utils.js';
import AmapMap from '../AmapMap.jsx';
import GuidePreviewRecord from './GuidePreviewRecord.jsx';

const center = [121.4362, 31.25315];
const guideZoom = 16.4;
const collectionDetails = ['bg', 'road', 'building'];
const garden = [121.43539, 31.25197];
const riverPath = [garden, [121.43519, 31.25219], [121.43509, 31.25252], [121.43511, 31.25284],
  [121.43524, 31.25315], [121.43536, 31.25346], [121.43555, 31.25382], [121.43571, 31.25417],
  [121.43596, 31.25431], [121.43622, 31.25430], [121.43649, 31.25414], [121.43671, 31.25389],
  [121.43681, 31.25360], [121.43682, 31.25331]];
const boundary = [[121.43550, 31.25326], [121.43587, 31.25353], [121.43628, 31.25350],
  [121.43659, 31.25324], [121.43673, 31.25282], [121.43667, 31.25249], [121.43644, 31.25224],
  [121.43600, 31.25216], [121.43564, 31.25235], [121.43545, 31.25272], [121.43550, 31.25326]];
const observations = [
  { position: garden, label: ['梦清园入口', 'Garden entrance'], body: ['从公园入口开始记录，留意步行道与河岸的连接。', 'Start at the garden entrance and note how the paths connect to the river.'] },
  { position: riverPath[5], label: ['滨水步道', 'Riverside path'], body: ['沿河记录步道的宽度、遮阴和可供停留的位置。', 'Record path width, shade, and places where people can stop along the river.'] },
  { position: riverPath.at(-1), label: ['河湾观察点', 'River bend'], body: ['回看步行路线，补记沿途的访谈与观察。', 'Review the walking route and add interview notes and observations.'] },
];
const layerIds = ['places', 'paths', 'area'];
const routeStyle = { color: '#a74430', weight: 4, opacity: 1, isOutline: true, outlineColor: '#fff8e9', borderWeight: 2 };
const areaStyle = { color: '#416d55', weight: 2, opacity: .94, fillColor: '#9fb58b', fillOpacity: .4, strokeStyle: 'dashed' };

function makeObservation(id, position, name, labelSide) {
  return { id, name, type: 'Point', geometry: { type: 'Point', coordinates: position }, style: { labelSide } };
}

function renderObservationMarker(feature) {
  const marker = document.createElement('span');
  marker.className = `guide-observation-marker is-${feature.style.labelSide}`;
  const number = document.createElement('span');
  number.className = 'guide-observation-number';
  number.textContent = String(feature.id).padStart(2, '0');
  const name = document.createElement('span');
  name.className = 'guide-observation-name';
  name.textContent = feature.name;
  marker.append(number, name);
  return marker;
}

function GuideLayerSymbol({ layer }) {
  return <span className={`guide-layer-symbol is-${layer}`} aria-hidden="true" />;
}

function MapDemo({ step, text, lang }) {
  const [base, setBase] = useState('standard');
  const [mapDetails, setMapDetails] = useState(BASE_MAP_FEATURES);
  const [visible, setVisible] = useState(layerIds);
  const [customLayers, setCustomLayers] = useState([]);
  const [layerName, setLayerName] = useState('');
  const [marker, setMarker] = useState(null);
  const [placing, setPlacing] = useState(false);
  const [drawing, setDrawing] = useState('');
  const [vertices, setVertices] = useState([]);
  const [drawn, setDrawn] = useState({});
  const [record, setRecord] = useState(0);
  const [replay, setReplay] = useState(0);
  const controller = useRef(null);
  const layerNames = [text('观察地点', 'Observations'), text('步行路线', 'Walking route'), text('调查范围', 'Study area')];
  const preview = step === 'preview';
  const isDrawing = step === 'draw' && drawing;
  const activeTool = isDrawing ? (drawing === 'area' ? 'polygon' : 'line') : 'pan';
  const observationMarkers = observations.map(({ position, label }, index) =>
    makeObservation(index + 1, position, text(...label), index === 1 ? 'left' : 'right'));
  let points = observationMarkers;
  if (preview) points = [observationMarkers[record]];
  if (step === 'mark') {
    points = marker
      ? [observationMarkers[0], makeObservation(2, marker, text('新观察点', 'New observation'), 'above')]
      : [observationMarkers[0]];
  }
  const layers = [
    { id: 'places', features: points },
    { id: 'paths', features: [{ id: 'guide-path', name: layerNames[1], type: 'LineString', geometry: { type: 'LineString', coordinates: drawn.path || riverPath }, style: routeStyle }] },
    { id: 'area', features: [{ id: 'guide-area', name: layerNames[2], type: 'Polygon', geometry: { type: 'Polygon', coordinates: [drawn.area || boundary] }, style: areaStyle }] },
  ].map((layer) => {
    let show = true;
    if (step === 'basemap') show = false;
    else if (step === 'layers') show = visible.includes(layer.id);
    else if (step === 'mark') show = layer.id === 'places';
    else if (isDrawing) show = layer.id !== (drawing === 'area' ? 'area' : 'paths');
    return { ...layer, style: {}, visible: show };
  });
  const mapData = {
    id: 'about-guide', center_lng: center[0], center_lat: center[1], zoom: guideZoom,
    base_map: step === 'basemap' ? base : 'fresh',
    base_map_features: step === 'basemap' ? mapDetails : collectionDetails, layers,
  };

  function goToRecord(index) {
    setRecord(index);
    controller.current?.setView(observations[index].position, 16);
  }

  function clickMap({ lng, lat }) {
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
    const position = [lng, lat];
    if (step === 'mark' && placing) {
      setMarker(position);
      setPlacing(false);
    } else if (isDrawing) {
      setVertices((points) => [...points, position]);
    }
  }

  function finishDrawing() {
    const coordinates = drawing === 'area' ? [...vertices, vertices[0]] : vertices;
    setDrawn((current) => ({ ...current, [drawing]: coordinates }));
    setDrawing('');
    setVertices([]);
  }

  return <>
    {step === 'basemap' && <div className="guide-demo-tools guide-basemap-tools">
      <div className="guide-basemap-options" role="group" aria-label={text('底图样式', 'Basemap styles')}>
        {['standard', 'terrain', 'dark'].map((key) => <button type="button" key={key} aria-pressed={base === key} onClick={() => setBase(key)}>
          <span className="guide-swatch" style={baseMapPreviewStyle(key)} aria-hidden="true" />{text(BASE_MAPS[key].name, BASE_MAPS[key].englishName)}
        </button>)}
      </div>
      {[['bg', '区域底色', 'Area fills'], ['road', '道路与路名', 'Roads and names']].map(([key, zh, english]) => <label key={key}>
        <input type="checkbox" checked={mapDetails.includes(key)} onChange={(event) => setMapDetails(event.target.checked ? [...mapDetails, key] : mapDetails.filter((id) => id !== key))} />{text(zh, english)}
      </label>)}
    </div>}
    {step === 'layers' && <div className="guide-demo-tools guide-layer-tools">
      <div role="group" className="guide-layer-list" aria-label={text('图层显示', 'Layer visibility')}>
        {[...layerNames, ...customLayers].map((name, index) => {
          const id = layerIds[index] || `custom-${index}`;
          return <label key={id}><input type="checkbox" checked={visible.includes(id)}
            onChange={(event) => setVisible(event.target.checked ? [...visible, id] : visible.filter((value) => value !== id))} />
            {layerIds[index] && <GuideLayerSymbol layer={id} />}{name}</label>;
        })}
      </div>
      <form className="guide-layer-form" onSubmit={(event) => {
        event.preventDefault();
        if (!layerName.trim()) return;
        setCustomLayers([...customLayers, layerName.trim()]);
        setVisible([...visible, `custom-${layerIds.length + customLayers.length}`]);
        setLayerName('');
      }}>
        <input aria-label={text('新图层名称', 'New layer name')} placeholder={text('新图层名称', 'New layer name')} value={layerName} maxLength={32} onChange={(event) => setLayerName(event.target.value)} />
        <button type="submit" disabled={!layerName.trim()}>{text('添加图层', 'Add layer')}</button>
      </form>
    </div>}
    {step === 'mark' && <div className="guide-demo-tools">
      <button type="button" onClick={() => controller.current?.setView(garden, 16)}><ScanLine size={15} />{text('定位梦清园', 'Find Mengqing Garden')}</button>
      <button type="button" aria-pressed={placing} onClick={() => setPlacing((current) => !current)}><MapPin size={15} />{text('添加标记', 'Add marker')}</button>
      <span role="status">{placing ? text('点击地图放置观察点', 'Click the map to place an observation') : marker && text('已添加观察点', 'Observation added')}</span>
    </div>}
    {step === 'draw' && <div className="guide-demo-tools">
      {[['path', Route, text('绘制路线', 'Draw route')], ['area', Pentagon, text('圈定范围', 'Draw area')]].map(([kind, Icon, label]) =>
        <button type="button" key={kind} aria-pressed={drawing === kind} onClick={() => { setDrawing(kind); setVertices([]); }}><Icon size={15} />{label}</button>)}
      {drawing && <>
        <button type="button" disabled={vertices.length < (drawing === 'area' ? 3 : 2)} onClick={finishDrawing}>{text('完成', 'Finish')}</button>
        <button type="button" onClick={() => { setDrawing(''); setVertices([]); }}>{text('取消', 'Cancel')}</button>
        <span role="status">{text(`在地图上逐点点击 · 已添加 ${vertices.length} 点`, `Click the map to add vertices · ${vertices.length} placed`)}</span>
      </>}
    </div>}
    <div className={preview ? 'guide-map-demo guide-preview-stage' : 'guide-map-demo'}>
    <figure className={`guide-map-figure${(step === 'mark' && placing) || isDrawing ? ' is-placing' : ''}`}>
      <figcaption className="guide-map-caption">
        <span><MapPin size={16} aria-hidden="true" />{text('上海 · 苏州河', 'Suzhou Creek, Shanghai')}</span>
        <button type="button" className="guide-reset-view" onClick={() => controller.current?.setView(center, guideZoom)}>{text('复位视角', 'Reset view')}</button>
      </figcaption>
      <AmapMap className="guide-live-map" mapData={mapData} poiEnabled={false} basemapHotspots={false} onMapClick={clickMap}
        activeTool={activeTool} draftPoints={isDrawing ? vertices : undefined} nativeLineTaps onPolygonClose={finishDrawing} renderPointMarker={renderObservationMarker}
        onReady={(map) => { controller.current = map; }} />
      {step === 'draw' && <ul className="guide-map-legend" aria-label={text('地图图例', 'Map legend')}>
        {layerIds.map((id, index) => <li key={id}><GuideLayerSymbol layer={id} />{layerNames[index]}</li>)}
      </ul>}
    </figure>
    {preview && <article className="guide-demo-record" aria-labelledby="guide-record-title">
      <header className="guide-preview-heading">
        <h4 id="guide-record-title">{text(...observations[record].label)}</h4>
        <button type="button" className="guide-replay" onClick={() => setReplay((current) => current + 1)}>
          <RotateCcw size={14} aria-hidden="true" />{text('重播动效', 'Replay')}
        </button>
      </header>
      <GuidePreviewRecord key={`${record}:${replay}:${lang}`} index={record} observation={observations[record]} lang={lang} />
      <div className="guide-record-nav" role="group" aria-label={text('演示记录翻页', 'Browse example records')}>
        <button type="button" disabled={record === 0} onClick={() => goToRecord(record - 1)}><ChevronLeft size={15} />{text('上一条记录', 'Previous record')}</button>
        <span>{record + 1} / {observations.length}</span>
        <button type="button" disabled={record === observations.length - 1} onClick={() => goToRecord(record + 1)}>{text('下一条记录', 'Next record')}<ChevronRight size={15} /></button>
      </div>
    </article>}
    </div>
    {step === 'draw' && (drawn.area || drawn.path) && !drawing && <p className="guide-status-line" role="status">{text('已更新示例地图。', 'Example map updated.')}</p>}
  </>;
}

function CreateDemo({ text }) {
  const [name, setName] = useState(text('苏州河田野调查', 'Suzhou Creek field study'));
  const [created, setCreated] = useState(false);
  return <form className="guide-exercise-panel guide-create-demo" onSubmit={(event) => { event.preventDefault(); setCreated(true); }}>
    <div className="guide-demo-form">
      <div className="guide-demo-project"><FolderOpen size={16} />{text('所属项目', 'Project')}<span>{text('田野调查练习', 'Field study practice')}</span></div>
      <label><Map size={16} />{text('地图名称', 'Map name')}<input required maxLength={100} value={name} onChange={(event) => { setName(event.target.value); setCreated(false); }} /></label>
      <button type="submit" className="guide-primary" disabled={!name.trim() || created}>{text('创建示例地图', 'Create example map')}</button>
    </div>
    <div className={`guide-demo-sheet${created ? ' is-created' : ''}`} aria-live="polite">
      {created ? <Check size={28} /> : <Map size={28} />}
      <strong>{created ? name.trim() : text('新建地图', 'New map')}</strong>
      <span>{created ? text('示例地图已创建。接下来可以练习选择底图。', 'Your example map is ready. Next, try changing the basemap.') : text('填写名称，查看创建后的示例。', 'Enter a name to see the new map.')}</span>
    </div>
  </form>;
}

function NotesDemo({ text }) {
  const [note, setNote] = useState(text('沿河步行时，记录可供休息和停留的空间。', 'As you walk along the river, note spaces for rest and gathering.'));
  const [divider, setDivider] = useState(false);
  const [photo, setPhoto] = useState(false);
  return <div className="guide-exercise-panel">
    <div className="guide-demo-tools">
      <button type="button" aria-pressed={photo} onClick={() => setPhoto(!photo)}><ImagePlus size={16} />{text('示例图片', 'Example image')}</button>
      <button type="button" aria-pressed={divider} onClick={() => setDivider(!divider)}><Minus size={16} />{text('分割线', 'Divider')}</button>
    </div>
    <div className="guide-notes-demo">
      <label><span>{text('观察笔记', 'Observation notes')}</span><textarea rows="4" value={note} onChange={(event) => setNote(event.target.value)} /></label>
      <article className="guide-demo-sheet">
        <strong>{text('苏州河梦清园', 'Mengqing Garden')}</strong>
        <p>{note}</p>
        {divider && <hr />}
        {photo && <img src="/images/about/drawing-a-route.webp" alt={text('在纸质地图上描画路线', 'Tracing a route on a paper map')} width="1536" height="1024" />}
      </article>
    </div>
  </div>;
}

function ShareDemo({ text }) {
  const [generated, setGenerated] = useState(false);
  const [copied, setCopied] = useState(false);
  const linkInput = useRef(null);
  const url = new URL('/?section=about&guide=preview#about-guide', window.location.origin).href;
  return <div className="guide-exercise-panel guide-share-demo">
    <div className="guide-demo-form">
      <div className="guide-access-label"><Eye size={17} />{text('访问权限', 'Access')}<strong>{text('仅查看', 'View only')}</strong></div>
      <button type="button" className="guide-primary" onClick={() => setGenerated(true)} disabled={generated}><Link2 size={16} />{text('生成演示链接', 'Generate example link')}</button>
      {generated && <label>{text('指南演示链接', 'Guide example link')}
        <input ref={linkInput} readOnly value={url} onFocus={(event) => event.target.select()} />
      </label>}
      {generated && <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(url); setCopied(true); }
        catch { linkInput.current?.select(); setCopied(false); }
      }}><Copy size={15} />{text('复制链接', 'Copy link')}</button>}
      {copied && <span className="guide-status-line" role="status">{text('已复制指南演示链接。', 'Guide example link copied.')}</span>}
    </div>
    <div className="guide-demo-sheet">
      <Layers size={27} />
      <strong>{text('苏州河田野调查', 'Suzhou Creek field study')}</strong>
      <span>{text('只读演示 · 观察点、步行路线、调查范围', 'Read-only example · Observations, walking route, and study area')}</span>
    </div>
  </div>;
}

export default function AboutGuideDemo({ step, lang }) {
  const en = lang === 'en';
  const text = (zh, english) => en ? english : zh;
  if (step === 'create') return <CreateDemo key={lang} text={text} />;
  if (step === 'notes') return <NotesDemo key={lang} text={text} />;
  if (step === 'share') return <ShareDemo text={text} />;
  return <MapDemo step={step} text={text} lang={lang} />;
}
