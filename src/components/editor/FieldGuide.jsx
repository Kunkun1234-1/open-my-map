import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronDown, ChevronLeft, ChevronRight, Layers, LocateFixed, X } from 'lucide-react';
import { guideSteps, lessonReference, shennanMap } from '../library/shennan-guide.js';
import { Annotations } from '../library/HistoryMap.jsx';
import { viewportPadding } from '../map-engine-utils.js';
import { frameRoute } from '../library/history-view.js';
import EventReference from '../library/EventReference.jsx';
import './field-guide.css';

export default function FieldGuide({ lang, map, controller, chapter, onChapter }) {
  const panel = useRef(null);
  const [collapsed, setCollapsed] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [year, setYear] = useState(null);
  const text = (zh, en) => lang === 'en' ? en : zh;
  const example = useMemo(() => shennanMap(lang), [lang]);
  const steps = useMemo(() => guideSteps(lang), [lang]);
  const step = steps[chapter];
  const reference = useMemo(() => lessonReference(example, chapter, step.actions.at(-1).scene), [example, chapter, step]);
  const events = reference.view.layers.flatMap(layer => layer.visible ? layer.features.filter(f => f.record) : []);
  const event = events.find(f => f.id === (year ?? (chapter === 5 ? 1992 : null))) ?? reference.event;
  const features = map.layers.flatMap(layer => layer.features);
  const total = type => features.filter(item => item.type === type).length;
  useLayoutEffect(() => {
    if (!overlay || !controller) return;
    const host = panel.current.closest('.editor-page');
    frameRoute(controller, reference.extent, host, viewportPadding(host));
  }, [controller, overlay, reference]);

  const close = () => {
    window.history.replaceState({ ...window.history.state, shennanGuide: false }, '');
    onChapter(null);
  };
  const change = index => {
    setYear(null);
    setExpanded(false);
    onChapter(index);
  };
  const locate = feature => {
    setYear(feature.id);
    const host = panel.current.closest('.editor-page');
    if (controller) frameRoute(controller, [feature.geometry.coordinates], host, viewportPadding(host));
  };

  return <>
    {overlay && controller && <div className="field-trace" aria-hidden="true">
      <Annotations controller={controller} map={reference.view} selectedId={event.id} trace />
    </div>}
    <aside ref={panel} className="field-guide" data-collapsed={collapsed} aria-label={text('深南大道制图指南', 'Shennan Boulevard guide')}
      onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') setCollapsed(true); }}>
      <header>
        <button type="button" aria-expanded={!collapsed} onClick={() => setCollapsed(value => !value)}>
          <BookOpen size={15} />{text('深南大道', 'Shennan Blvd')} · {chapter + 1}/{steps.length}
          <ChevronDown size={16} />
        </button>
        <button type="button" aria-label={text('关闭指南', 'Close guide')} onClick={close}><X size={16} /></button>
      </header>
      {!collapsed && <div>
        <h3>{step.title}</h3>
        <div className="field-tools">
          <button type="button" disabled={!controller} aria-pressed={overlay} onClick={() => setOverlay(!overlay)}><Layers size={15} />{overlay ? text('隐藏示例', 'Hide example') : text('叠加本章示例', 'Overlay example')}</button>
          <button type="button" disabled={!controller} onClick={() => locate(event)}>
            <LocateFixed size={15} />{text('定位地标', 'Locate')}</button>
        </div>
        {overlay && <small>{text('虚线和手绘地标仅供对照，不会写入你的地图。', 'Dashed lines and illustrated landmarks are read-only guides.')}</small>}
        <ol>{step.actions.map(action => <li key={action.scene}>{action.label}</li>)}</ol>
        {events.length > 1 && <div className="field-years">
          {events.map(f => <button type="button" key={f.id} title={f.name} aria-pressed={event.id === f.id}
            onClick={() => locate(f)}>{f.id}</button>)}
        </div>}
        <EventReference lang={lang} event={event} expanded={expanded} onClick={() => setExpanded(!expanded)} />
        {expanded && <figure className="field-photo">
          <img src={event.attachments[0].url} alt={event.record.caption} />
          <figcaption><a href={event.record.photoSource} target="_blank" rel="noreferrer">{event.record.credit}</a></figcaption>
          {event.record.marks.map(mark => <p key={mark.name}><strong>{mark.name}</strong> · {mark.note}</p>)}
        </figure>}
        <p aria-live="polite">{text('当前地图', 'Current map')} · {total('Point')} {text('个点', 'points')} · {total('LineString')} {text('条线', 'lines')} · {total('Polygon')} {text('个面', 'areas')}</p>
        <footer>
          <button type="button" disabled={chapter === 1} onClick={() => change(chapter - 1)}><ChevronLeft size={15} />{text('上一步', 'Previous')}</button>
          {chapter < steps.length - 1
            ? <button type="button" onClick={() => change(chapter + 1)}>{text('下一步', 'Next')}<ChevronRight size={15} /></button>
            : <button type="button" onClick={close}>{text('完成指南', 'Finish guide')}</button>}
        </footer>
      </div>}
    </aside>
  </>;
}
