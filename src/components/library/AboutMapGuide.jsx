import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft, BookOpen, ChevronLeft, ChevronRight, Download,
  Eye, MousePointerClick, Pause, Play, RotateCcw,
} from 'lucide-react';
import { exportGeoJson } from '../../utils.js';
import SharedMapViewer from '../SharedMapViewer.jsx';
import RouteSketch from './RouteSketch.jsx';
import GuideScene from './GuideScene.jsx';
import GuideAtlas, { PhotoNote } from './GuideAtlas.jsx';
import HistoryMap from './HistoryMap.jsx';
import { historyLayers } from './history-view.js';
import EventReference from './EventReference.jsx';
import { guideSteps, lessonReference, shennanMap } from './shennan-guide.js';
import './about-map-guide.css';

const number = value => String(value).padStart(2, '0');

const presentHistory = layers => historyLayers(layers, true);

function ExamplePreview({ map, lang, close }) {
  const back = useRef(null);
  useEffect(() => {
    const opener = document.activeElement;
    const app = document.getElementById('root');
    const previous = app.inert;
    app.inert = true;
    back.current.focus();
    return () => {
      app.inert = previous;
      opener?.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div className="guide-preview" role="dialog" aria-modal="true" aria-label={map.name}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.defaultPrevented && event.currentTarget.contains(event.target)) close();
      }}>
      <header>
        <button type="button" ref={back} onClick={close}><ArrowLeft size={17} />{lang === 'en' ? 'Back to guide' : '返回指南'}</button>
        <button type="button" onClick={() => exportGeoJson(map)}><Download size={16} />{lang === 'en' ? 'Download GeoJSON' : '下载 GeoJSON'}</button>
      </header>
      <SharedMapViewer mapData={map} onExit={close} presentLayers={presentHistory}
        renderMapFallback={(data, selection) => <RouteSketch map={data} lang={lang} {...selection} />} />
    </div>, document.body,
  );
}

export default function AboutMapGuide({ t, lang }) {
  const text = (zh, en) => lang === 'en' ? en : zh;
  const map = useMemo(() => shennanMap(lang), [lang]);
  const [sourceYear, setSourceYear] = useState(1987);
  const [result, setResult] = useState(false);
  const [showPhoto, setShowPhoto] = useState(false);
  const [picked, setPicked] = useState(null);
  const sourceEvent = map.layers.flatMap(layer => layer.features).find(f => f.id === sourceYear);
  const steps = useMemo(() => guideSteps(lang, sourceEvent), [lang, sourceEvent]);
  const [chapter, setChapter] = useState(0);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [preview, setPreview] = useState(false);
  const bench = useRef(null);
  const step = steps[chapter];
  const action = step.actions[frame];
  const reference = useMemo(() => lessonReference(map, chapter, action.scene, sourceYear), [map, chapter, action.scene, sourceYear]);
  const shown = reference.view.layers.flatMap(layer => layer.visible ? layer.features : [])
    .find(f => f.id === picked && f.record) ?? reference.event;
  const usesPhoto = action.scene === 'photo' || action.scene === 'saveNote';
  const lastChapter = chapter === steps.length - 1;
  const ended = lastChapter && frame === step.actions.length - 1;
  const count = steps.flatMap(item => item.actions).length;
  const position = steps.slice(0, chapter).reduce((n, item) => n + item.actions.length, 0) + frame + 1;

  function go(index, substep = 0, play = false) {
    setPlaying(play);
    setPicked(null);
    if (index !== chapter) {
      setSourceYear(1987);
      setShowPhoto(false);
    }
    setChapter(index);
    setFrame(substep);
  }
  function openLesson(scene, id) {
    const index = steps.findIndex(item => item.actions.some(action => action.scene === scene));
    if (index < 0) return;
    go(index, steps[index].actions.findIndex(action => action.scene === scene));
    setSourceYear(id >= 1980 ? id : scene === 'second' ? 1989 : 1987);
    setResult(false);
    setShowPhoto(false);
    bench.current.scrollIntoView({ block: 'start', behavior:
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
  function advance(play = false) {
    if (ended) go(0);
    else if (frame === step.actions.length - 1) go(chapter + 1, 0, play);
    else go(chapter, frame + 1, play);
  }
  function togglePlay() {
    if (ended) go(0, 0, true);
    else setPlaying(value => !value);
  }
  useEffect(() => {
    if (!playing) return;
    if (ended) { setPlaying(false); return; }
    const timer = window.setTimeout(() => advance(true), Math.max(4250, action.label.length * (lang === 'en' ? 52 : 120)));
    return () => window.clearTimeout(timer);
  }, [playing, action, ended, lang]);
  useEffect(() => {
    if (!playing) return;
    const pause = () => { if (document.hidden) setPlaying(false); };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) setPlaying(false);
    });
    observer.observe(bench.current);
    document.addEventListener('visibilitychange', pause);
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', pause); };
  }, [playing]);

  const showPreview = () => { setPlaying(false); setPreview(true); };
  const playLabel = playing ? text('暂停演示', 'Pause') : ended ? text('重播演示', 'Replay') : text('播放演示', 'Play demo');
  const advanceLabel = ended ? text('回到第一步', 'Return to start') : text('下一个操作', 'Next action');

  return <section id="about-guide" className="map-guide" aria-labelledby="map-guide-heading">
    <div className="guide-book">
      <header className="map-guide-heading">
        <div>
          <span className="guide-kicker">{text('深圳城市史  /  1979–1995', 'Shenzhen history  /  1979–1995')}</span>
          <h2 id="map-guide-heading"><em>{text('深南大道', 'Shennan Boulevard')}</em>{text('，向西生长', ' grows west')}</h2>
          <p>{text('从蔡屋围的一段柏油路，到横穿深圳的城市干道。切换年代，看看这条路如何改变沿途的街区。', 'From a strip of asphalt in Caiwuwei to a citywide boulevard. Switch periods to see how the neighbourhoods changed.')}</p>
        </div>
      </header>
      <GuideAtlas map={map} lang={lang} onLesson={openLesson} />
      <section id="guide-workbench" className="guide-workbench" ref={bench} aria-labelledby="guide-demo-title">
        <header className="guide-demo-heading">
          <h3 id="guide-demo-title">{text('怎样绘制这张历史地图', 'Mapping this history')}</h3>
          <div className="guide-controls">
            <button type="button" className="guide-button" onClick={togglePlay}>
              {playing ? <Pause size={14} /> : ended ? <RotateCcw size={14} /> : <Play size={14} fill="currentColor" />}{playLabel}
            </button>
            <span>{number(position)} / {count}</span>
          </div>
        </header>
        <nav className="guide-chapters" aria-label={t('dashboard.aboutPage.guide.navigation')}>
          {steps.map((item, index) => <button type="button" key={index} aria-current={index === chapter ? 'step' : undefined} onClick={() => go(index)}>
            <span>{number(index + 1)}</span>{item.label}
          </button>)}
        </nav>
        <div className="guide-lesson">
          <div className="guide-player">
            <div className="guide-views" role="group" aria-label={text('查看本步', 'Step view')}>
              <button type="button" aria-pressed={!result} onClick={() => setResult(false)}>
                <MousePointerClick size={16}/>{text('操作演示', 'Editor demo')}
              </button>
              <button type="button" aria-pressed={result} onClick={() => { setResult(true); setPlaying(false); }}>
                <Eye size={16}/>{text('本步成图', 'Step result')}
              </button>
            </div>
            {result ? <HistoryMap map={reference.view} lang={lang} selectedId={shown.id}
              extent={reference.extent} focus={chapter === 6 || action.scene === 'search' ? reference.event.geometry.coordinates : null}
              onSelect={feature => {
                if (feature.record) { setPicked(feature.id); setPlaying(false); }
                else if (feature.type === 'LineString') openLesson(feature.id === 100 ? 'vertices' : 'extend');
                else openLesson(feature.id === 200 ? 'tint' : 'outline');
              }} />
            : <GuideScene sourceEvent={sourceEvent} action={action} chapter={chapter} lang={lang} map={map} t={t}
              onAdvance={action.scene === 'preview' ? () => { advance(); showPreview(); } : () => advance()}
              advanceLabel={action.scene === 'preview' ? text('预览示例地图', 'Preview example map') : advanceLabel} />}
            <div className="guide-scrub">
              <button type="button" aria-label={text('上一个操作', 'Previous action')} disabled={position === 1}
                onClick={() => frame ? go(chapter, frame - 1) : go(chapter - 1, steps[chapter - 1].actions.length - 1)}>
                <ChevronLeft size={18} />
              </button>
              <span><MousePointerClick size={16} />{result
                ? text('可拖动地图，点地标对照史料', 'Drag the map or select a landmark')
                : action.scene === 'preview'
                ? text('点画面查看成图', 'Click to view the example')
                : text('点画面继续', 'Click to advance')}</span>
              <button type="button" aria-label={advanceLabel} onClick={() => advance()}>
                {ended ? <RotateCcw size={16} /> : <ChevronRight size={18} />}
              </button>
            </div>
            {usesPhoto && <EventReference event={sourceEvent} lang={lang} expanded={showPhoto}
              onClick={() => { setShowPhoto(!showPhoto); setPlaying(false); }} />}
          </div>
          <div className="guide-instruction">
            <h4>{step.title}</h4>
            <ol aria-live="polite">{step.actions.map((item, i) => <li key={item.scene}>
              <button type="button" aria-current={i === frame ? 'step' : undefined} onClick={() => go(chapter, i)}>
                <span aria-hidden="true">{i + 1}</span>{item.label}
              </button>
            </li>)}</ol>
            <p className="guide-tip"><BookOpen size={17} />{step.tip}</p>
          </div>
        </div>
        {usesPhoto && showPhoto && <div className="guide-atlas guide-step-photo">
          <PhotoNote key={sourceEvent.id} event={sourceEvent} text={text} />
        </div>}
      </section>
    </div>
    {preview && <ExamplePreview map={map} lang={lang} close={() => setPreview(false)} />}
  </section>;
}
