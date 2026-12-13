import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MousePointer2, Search, X } from 'lucide-react';
import { AMAP_CONFIGURED } from '../../amap.js';
import AmapMap from '../AmapMap.jsx';
import BaseMapPicker from '../editor/BaseMapPicker.jsx';
import { DraftFeatureCard, DrawingToolbar, LayerNameDialog, MapActions, ShareDialog } from '../editor/EditorControls.jsx';
import FeatureCard from '../editor/FeatureCard.jsx';
import FeatureDetailEditor from '../editor/FeatureDetailEditor.jsx';
import ReferenceGeometryStyleFields from '../editor/ReferenceGeometryStyleFields.jsx';
import LayerPanel from '../editor/LayerPanel.jsx';
import { SearchPlacePopup } from '../editor/SearchPlaceCard.jsx';
import RouteSketch from './RouteSketch.jsx';
import { Annotations } from './HistoryMap.jsx';
import { frameRoute, historyLayers } from './history-view.js';
import LibraryHero from './LibraryHero.jsx';
import MapFormFields from './MapFormFields.jsx';
import { pinScenes, sceneMap } from './shennan-guide.js';
import './guide-scene.css';

const noop = () => {};
const areaScenes = ['shape', 'outline', 'saveArea', 'tint'];
const drawScenes = ['line', 'vertices', 'extend', 'saveLine', ...areaScenes];
const sidebarScenes = ['rename', 'layer', 'layerName', 'selected', 'second', 'pins', 'compare', 'preview', 'share'];
const noteScenes = ['note', 'photo', 'saveNote'];

function CreateScene({ scene, map, t, lang }) {
  return <div className="workspace-home guide-home">
    <LibraryHero t={t} slide={0} onCreateMap={noop} onCreateProject={noop} backgroundUrlOverride="" />
    {scene !== 'home' && <div className="guide-form-shade">
      <div className="dashboard-dialog">
        <div className="dashboard-dialog-inner">
          <header><h2>{t('dashboard.createMapTitle')}</h2><button className="icon-button"><X size={20} /></button></header>
          <form className="dialog-form">
            <MapFormFields autoFocus={false} mapForm={{ name: map.name, projectId: '1' }}
              editableProjects={[{ id: 1, name: lang === 'en' ? 'Shenzhen history' : '深圳城市史' }]} />
            <footer className="dialog-actions">
              <button type="button" className="text-button">{t('common.cancel')}</button>
              <button className="dashboard-primary">{t('library.createMap')}</button>
            </footer>
          </form>
        </div>
      </div>
    </div>}
  </div>;
}

function EditorSidebar({ map, scene, t, lang }) {
  const limit = ['rename', 'layer', 'layerName'].includes(scene) ? 1 : 2;
  const layers = map.layers.slice(0, limit);
  if (scene === 'rename') layers[0] = { ...layers[0], name: lang === 'en' ? 'Untitled layer' : '无标题图层' };
  return <aside className="editor-sidebar">
    <section className="map-meta-panel">
      <input readOnly className="map-title-input" value={map.name} />
      <span className="map-description-input">{t('editor.allSaved')}</span>
    </section>
    <MapActions />
    <LayerPanel t={t} lang={lang} layers={layers} selectedLayerId={['second', 'compare'].includes(scene) ? 2 : 1}
      expandedLayers={{ 1: scene === 'pins' }} onToggleLayer={noop} />
  </aside>;
}

function GuideMap({ map, scene, lang, draftPoints, pin, chapter, extent, sourceEvent }) {
  const host = useRef(null);
  const [controller, setController] = useState(null);
  const focus = pin?.geometry.coordinates ?? (chapter === 6 || scene === 'search' ? sourceEvent.geometry.coordinates : null);
  const [progress, setProgress] = useState(null);
  useLayoutEffect(() => {
    if (!draftPoints.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setProgress(null);
      return;
    }
    setProgress(1);
    const timers = draftPoints.slice(1).map((_, i) => window.setTimeout(() => setProgress(i + 2), Math.min(440, 3300 / draftPoints.length) * (i + 1)));
    return () => timers.forEach(timer => window.clearTimeout(timer));
  }, [scene, draftPoints.length]);
  const drawing = draftPoints.slice(0, progress ?? draftPoints.length);
  const illustrate = ['line', 'vertices', 'extend', 'outline'].includes(scene);
  const rendered = useMemo(() => ({
    ...map, layers: historyLayers(map.layers, !illustrate),
  }), [map, illustrate]);
  const closeUp = areaScenes.includes(scene);
  const local = chapter === 3 || chapter === 4;
  useEffect(() => {
    if (!controller) return;
    const resize = () => {
      controller.resize();
      if (focus) {
        controller.setView([focus[0], focus[1] + 0.0037], 15, { immediate: true });
        return;
      }
      if (sidebarScenes.includes(scene)) controller.fitPositions(extent);
      else frameRoute(controller, extent, host.current);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host.current);
    return () => observer.disconnect();
  }, [controller, closeUp, focus, extent, scene]);
  return <div ref={host} className="guide-map">
    <RouteSketch map={map} local={local} detail={closeUp} lang={lang} draft={drawing} polygon={scene === 'outline'} />
    {AMAP_CONFIGURED && <AmapMap className="guide-live-map" mapData={rendered} onReady={setController}
      scrollWheel={false} poiEnabled={false} basemapHotspots={false} draftPoints={drawing}
      searchCandidates={pin ? [{ id: pin.id, index: 1, name: pin.name, active: true, position: focus }] : []}
      activeTool={scene === 'outline' ? 'polygon' : ['vertices', 'extend'].includes(scene) ? 'line' : 'pan'} />}
    {illustrate && controller && <Annotations controller={controller} map={map} />}
  </div>;
}

function EditorScene({ map, action, chapter, lang, t, sourceEvent }) {
  const { scene } = action;
  const shown = useMemo(() => sceneMap(map, scene, chapter), [map, scene, chapter]);
  const [early, late] = map.layers;
  const pin = early.features[pinScenes.indexOf(scene)];
  const search = scene === 'search' ? { name: '深圳上海宾馆' } : pin;
  const shape = areaScenes.includes(scene);
  const line = (chapter <= 4 && chapter >= 3 ? early : late).features.find(feature => feature.type === 'LineString');
  const area = late.features.find(feature => feature.type === 'Polygon');
  // Keep the real saved route intact, but show just the principal drawing handles.
  const draftPoints = ['vertices', 'extend'].includes(scene) ? line.geometry.coordinates.filter((_, i, path) =>
    i === path.length - 1 || i % Math.ceil(path.length / 14) === 0)
    : scene === 'outline' ? area.geometry.coordinates[0].slice(0, -1) : [];
  const note = scene === 'note' ? { ...sourceEvent, detail_blocks: sourceEvent.detail_blocks.slice(0, 1), attachments: [] } : sourceEvent;
  const text = (zh, en) => lang === 'en' ? en : zh;

  return <div className="editor-page guide-editor">
    <GuideMap chapter={chapter} extent={shape ? area.geometry.coordinates[0] : line.geometry.coordinates}
      sourceEvent={scene === 'search' ? early.features[2] : sourceEvent} pin={pin} map={shown} scene={scene} lang={lang} draftPoints={draftPoints} />
    {sidebarScenes.includes(scene) && <EditorSidebar map={shown} scene={scene} lang={lang} t={t} />}
    {scene === 'layerName' && <LayerNameDialog initialName={late.name} autoFocus={false} />}
    {(search || drawScenes.includes(scene)) && <div className="map-search-bar">
      <Search className="search-leading-icon" size={17} />
      <input readOnly placeholder={t('editor.searchPlace')} value={search?.name || ''} />
      {search && <button className="icon-button"><X size={18} /></button>}
      <button className="search-submit"><Search size={19} /></button>
    </div>}
    {drawScenes.includes(scene) && <DrawingToolbar activeTool={shape ? 'polygon' : 'line'} canUndo previewShapes={scene === 'shape'} />}
    {draftPoints.length > 0 && <div className="tool-instruction">
      {draftPoints.length} {text('个顶点', 'vertices')}
      <button className="finish-drawing-button">{text('完成', 'Finish')}</button><button><X size={15} /></button>
    </div>}
    {(scene === 'base' || scene === 'light') && <BaseMapPicker value={shown.base_map}
      features={shown.base_map_features} open={scene === 'light'} lang={lang} />}
    {pin && <div className="guide-popup"><SearchPlacePopup canAdd place={pin} layerName={early.name} /></div>}
    {(scene === 'saveLine' || scene === 'saveArea') && <div className="guide-draft">
      <DraftFeatureCard key={scene} autoFocus={false} feature={shape ? area : line} />
    </div>}
    {(scene === 'arrows' || scene === 'tint') && <div className="marker-style-popover geometry-style-popover reference-style-popover guide-palette">
      <ReferenceGeometryStyleFields type={scene === 'arrows' ? 'LineString' : 'Polygon'} lang={lang}
        value={(scene === 'arrows' ? line : area).style} onChange={noop} onCommit={noop} />
    </div>}
    {scene === 'pencil' && <div className="guide-popup">
      <FeatureCard feature={{ ...sourceEvent, attachments: [], detail_blocks: [] }} layer={sourceEvent.id > 1987 ? late : early} canEdit lang={lang} onRoute={noop} />
    </div>}
    {noteScenes.includes(scene) && <FeatureDetailEditor key={scene} embedded compactTools feature={note} lang={lang} />}
    {(scene === 'link' || scene === 'copy') && <ShareDialog map={map} share={scene === 'copy' ? { token: '…' } : null} />}
  </div>;
}

export default function GuideScene({ action, chapter, lang, t, map, sourceEvent = map.layers[0].features[3], onAdvance, advanceLabel }) {
  const stageRef = useRef(null);
  const markerRef = useRef(null);

  // Measure the actual control, including after a font or viewport change.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const marker = markerRef.current;
    const match = stage.querySelector(action.target);
    const target = match?.closest('button') ?? match;
    if (!target) { marker.hidden = true; return; }
    const place = () => {
      const frame = stage.getBoundingClientRect();
      const box = target.getBoundingClientRect();
      marker.hidden = !box.width || !box.height;
      Object.assign(marker.style, {
        left: box.left - frame.left - stage.clientLeft - 3 + 'px', top: box.top - frame.top - stage.clientTop - 3 + 'px',
        width: box.width + 6 + 'px', height: box.height + 6 + 'px',
      });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(stage);
    observer.observe(target);
    document.fonts?.addEventListener('loadingdone', place);
    return () => { observer.disconnect(); document.fonts?.removeEventListener('loadingdone', place); };
  }, [action, chapter]);

  return <div ref={stageRef} className="guide-scene" data-scene={action.scene}>
    <div inert aria-hidden="true" className="guide-frame">
      {chapter === 0 ? <CreateScene scene={action.scene} lang={lang} t={t} map={map} />
        : <EditorScene sourceEvent={sourceEvent} map={map} action={action} chapter={chapter} lang={lang} t={t} />}
    </div>
    <button className="guide-advance" type="button" onClick={onAdvance} aria-label={advanceLabel}>
      <span ref={markerRef} className="guide-target" aria-hidden="true">
        <MousePointer2 key={action.scene} size={27} fill="currentColor" stroke="white" />
      </span>
    </button>
  </div>;
}
