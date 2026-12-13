import { useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Layers } from 'lucide-react';
import HistoryMap from './HistoryMap.jsx';
import { lessonFor } from './shennan-guide.js';
import './guide-atlas.css';

function Source({ href, children }) {
  return <a href={href} target="_blank" rel="noreferrer">{children}<ArrowUpRight size={13} /></a>;
}

export function PhotoNote({ event, text, jump }) {
  const [mark, setMark] = useState(0);
  const { record, attachments } = event;
  return <article className="atlas-note" aria-label={event.name} style={{ '--station': event.style.color }}>
    <figure>
      <div className="atlas-print">
        <img src={attachments[0].url} alt={record.caption} loading="lazy" />
        {record.marks.map(({ x, y, name }, i) => <button key={i} type="button" className="atlas-spot"
          style={{ left: x + '%', top: y + '%' }} onClick={() => setMark(i)} aria-label={name} aria-pressed={mark === i}>
          {i + 1}
        </button>)}
      </div>
      <figcaption>{record.date} · {record.caption}{' · '}<Source href={record.photoSource}>{record.credit}</Source></figcaption>
    </figure>
    <div className="atlas-story">
      <p className="atlas-dateline">{event.name}</p>
      <h4>{record.title}</h4>
      <p>{record.history}</p>
      <Source href={record.source}>{record.sourceName}</Source>
      <div className="atlas-key" role="group" aria-label={text('照片标注', 'Photo annotations')}>
        {record.marks.map(({ name }, i) => <button type="button" key={i} onClick={() => setMark(i)} aria-pressed={mark === i}>
          <b>{i + 1}</b>{name}
        </button>)}
      </div>
      <p aria-live="polite">{record.marks[mark].note}</p>
      {record.document && <details><summary>{text('翻看扩路通知原件', 'See the municipal notice')}</summary>
        <img src={record.document.url} alt={record.document.caption} loading="lazy" />
        <small>{record.document.caption}</small>
      </details>}
      {jump && (event.id === 1980 || event.id === 1995) &&
        <button type="button" className="atlas-return" onClick={() => jump(event.id === 1980 ? 1995 : 1980)}>
          {event.id === 1980 ? text('对照 1995 年的街景', 'Compare with 1995') : text('回看 1981 年的蔡屋围', 'Look back to 1981')}<ArrowUpRight size={16} />
        </button>}
    </div>
  </article>;
}

export default function GuideAtlas({ map, lang, onLesson }) {
  const t = (zh, en) => lang === 'en' ? en : zh;
  const [mode, setMode] = useState(2);
  const timeline = useRef(null);
  const [year, setYear] = useState(1987);
  const [focus, setFocus] = useState(null);
  const view = useMemo(() => ({ ...map,
    layers: map.layers.map((layer, i) => ({ ...layer, visible: mode === 2 || mode === i })),
  }), [map, mode]);
  const { layers } = view;
  const extent = layers[mode === 0 ? 0 : 1].features.find(f => f.type === 'LineString').geometry.coordinates;
  const events = layers.filter(layer => layer.visible).flatMap(layer => layer.features.filter(f => f.type === 'Point'));
  const selected = events.findIndex(event => event.id === year);
  const current = events[selected];
  const compare = mode === 2;
  const active = layers[mode];
  const choose = index => {
    setFocus(null);
    setMode(index);
    if (index !== 2) setYear(index ? 1989 : 1987);
  };
  const jump = id => { choose(id === 1980 ? 0 : 1); setYear(id); };
  function reveal(id) {
    setYear(id);
    setFocus([...events.find(event => event.id === id).geometry.coordinates]);
  }
  function select(feature) {
    if (feature.type === 'Point') setYear(feature.id);
    else onLesson(lessonFor(feature.id), feature.id);
  }
  function readPhoto() {
    timeline.current.scrollIntoView({ block: 'start', behavior:
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
  const move = step => reveal(events[(selected + step + events.length) % events.length].id);

  return <section id="guide-atlas" className="guide-atlas" aria-label={t('深南大道历史地图', 'Shennan Boulevard history map')}>
    <nav className="atlas-periods" aria-label={t('历史图层', 'Historical layers')}>
      {layers.map(({ period, title, color }, i) => <button key={period} type="button" style={{ '--ink': color }}
        onClick={() => choose(i)} aria-pressed={mode === i}>
        <b>{period}</b><span>{title}</span>
      </button>)}
      <button type="button" onClick={() => choose(2)} aria-pressed={compare}>
        <Layers size={18} />{t('叠加对照', 'Compare')}
      </button>
    </nav>
    <div className="atlas-result" aria-live="polite" style={{ '--ink': active?.color }}>
      <strong>{compare ? '6.8 → 25.6' : active.length}<small> km</small></strong>
      <p>{compare ? t('从上海宾馆看变化。往东，砖红色是 1987 年的十里长街。往西，青绿色是后来延伸至南头的路段。', 'From Shanghai Hotel, the brick-red street runs east as in 1987. Teal follows the later extension west to Nantou.') : active.result}</p>
      <span>{t('点地标看旧照，点年份放大定位', 'Select a place or zoom to a year')}</span>
    </div>
    <HistoryMap map={view} lang={lang} extent={extent} selectedId={year} focus={focus} onSelect={select}>
      <button type="button" className="atlas-photo-link" onClick={readPhoto} style={{ '--ink': current.style.color }}>
        <img src={current.attachments[0].url} alt="" />
        <span>{current.name}<small>{t('查看照片标注', 'Photo notes')} ↓</small></span>
      </button>
    </HistoryMap>
    <nav ref={timeline} className="atlas-timeline" aria-label={t('按年份浏览历史事件', 'Events by year')}>
      <button type="button" onClick={() => move(-1)} aria-label={t('上一件事', 'Previous event')}><ChevronLeft size={18} /></button>
      <div className={compare ? 'is-comparing' : undefined} style={{ '--count': events.length }}>
        {events.map(event => <button type="button" key={event.id} onClick={() => reveal(event.id)}
          aria-label={event.name} aria-pressed={event.id === year} style={{ '--ink': event.style.color }}>
          <img src={event.attachments[0].url} loading="lazy" alt="" /><span>{event.id}</span>
        </button>)}
      </div>
      <button type="button" onClick={() => move(1)} aria-label={t('下一件事', 'Next event')}><ChevronRight size={18} /></button>
    </nav>
    <PhotoNote key={current.id} event={current} text={t} jump={jump} />
  </section>;
}
