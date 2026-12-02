import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Pause, Play } from 'lucide-react';
import AboutProjectReveal from './AboutProjectReveal.jsx';
import './about-field-notes.css';

const chapters = [
  { key: 'places', image: '/images/default-covers/chengdu-teahouse.webp' },
  { key: 'routes', image: '/images/default-covers/desert-road.webp' },
  { key: 'collaboration', image: '/images/default-covers/chengdu-night-market.webp' },
];

function titleLines(title) {
  const words = title.trim().split(/\s+/);
  if (words.length > 1) {
    const middle = Math.ceil(words.length / 2);
    return [words.slice(0, middle).join(' '), words.slice(middle).join(' ')];
  }
  const characters = Array.from(title);
  const middle = Math.ceil(characters.length / 2);
  return [characters.slice(0, middle).join(''), characters.slice(middle).join('')];
}

export default function AboutFieldNotes({ t, onOpenMaps }) {
  const [{ index: activeIndex, previous: previousIndex, direction }, setActive] = useState({ index: 0, previous: 0, direction: 'next' });
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);
  const activeIndexRef = useRef(0);
  const stageRef = useRef(null);
  const dotsRef = useRef([]);
  const copy = (key) => t(`dashboard.aboutPage.${key}`);

  const activate = useCallback((index, forcedDirection) => {
    if (index === activeIndexRef.current) return;
    setActive({
      index,
      previous: activeIndexRef.current,
      direction: forcedDirection || (index > activeIndexRef.current ? 'next' : 'previous'),
    });
    activeIndexRef.current = index;
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setPlaying(!media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !('IntersectionObserver' in window)) return undefined;
    let inView = false;
    const sync = () => setVisible(inView && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.intersectionRatio >= .8;
      sync();
    }, { threshold: .8 });
    observer.observe(stage);
    document.addEventListener('visibilitychange', sync);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  const autoPlaying = playing && visible && ready;
  useEffect(() => {
    if (!autoPlaying) return undefined;
    const timer = window.setTimeout(() => activate((activeIndex + 1) % chapters.length, 'next'), 5000);
    return () => window.clearTimeout(timer);
  }, [activate, activeIndex, autoPlaying]);

  const goTo = (index, moveFocus = false) => {
    const nextIndex = Math.min(Math.max(index, 0), chapters.length - 1);
    activate(nextIndex);
    if (moveFocus) dotsRef.current[nextIndex]?.focus({ preventScroll: true });
  };

  const onDotsKeyDown = (event) => {
    const targetByKey = {
      ArrowLeft: activeIndex - 1,
      ArrowUp: activeIndex - 1,
      ArrowRight: activeIndex + 1,
      ArrowDown: activeIndex + 1,
      Home: 0,
      End: chapters.length - 1,
    };
    if (!(event.key in targetByKey)) return;
    event.preventDefault();
    goTo(targetByKey[event.key], true);
  };

  return (
    <section id="about-projects" className="about-field-notes" aria-labelledby="about-field-notes-title">
      <div ref={stageRef} className="about-field-notes-stage" data-direction={direction} data-playing={autoPlaying}>
        <AboutProjectReveal onReady={setReady} />
        <div className="about-field-notes-media" aria-hidden="true">
          {chapters.map(({ key, image }, index) => (
            <img key={key} className={`${index === activeIndex ? 'is-active' : ''}${index === previousIndex && index !== activeIndex ? ' is-backing' : ''}`}
              src={image} alt="" loading={index ? 'lazy' : 'eager'} />
          ))}
        </div>
        <div className="about-field-notes-shade" aria-hidden="true" />

        <div className="about-field-notes-projects" aria-hidden={!ready} aria-live="polite">
          {chapters.map(({ key }, index) => (
            <article role="tabpanel" aria-label={copy(`${key}.title`)} id={`about-field-panel-${key}`} key={key}
              className={index === activeIndex ? 'is-active' : ''} aria-hidden={index !== activeIndex}>
              <h2>{titleLines(copy(`${key}.title`)).map((line) => (
                <span key={line}><b>{line}</b></span>
              ))}</h2>
              <p className="about-field-notes-caption">{copy(`${key}.caption`)}</p>
            </article>
          ))}
        </div>

        <footer className="about-field-notes-bar" inert={!ready}>
          <div className="about-field-notes-bar-left">
            <p id="about-field-notes-title">{copy('uses')}</p>
            <button type="button" onClick={onOpenMaps}>
              {copy('openMaps')} <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="about-field-notes-pagination">
            <p aria-live="polite"><span>{activeIndex + 1}</span> / {chapters.length}</p>
            <div className="about-field-notes-pagination-row">
              <div role="tablist" aria-label={copy('uses')} onKeyDown={onDotsKeyDown}>
                {chapters.map(({ key }, index) => (
                  <button key={key} ref={(node) => { dotsRef.current[index] = node; }} type="button"
                    role="tab" aria-selected={index === activeIndex}
                    aria-controls={`about-field-panel-${key}`}
                    aria-label={`${index + 1}/${chapters.length} · ${copy(`${key}.title`)}`}
                    tabIndex={index === activeIndex ? 0 : -1} onClick={() => goTo(index)} />
                ))}
              </div>
              <button type="button" className="about-field-notes-playback"
                aria-label={copy(playing ? 'pause' : 'resume')} onClick={() => setPlaying((value) => !value)}>
                {playing ? <Pause size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
              </button>
            </div>
          </div>

          <div className="about-field-notes-descriptors" aria-live="polite">
            {chapters.map(({ key }, index) => (
              <p key={key} className={index === activeIndex ? 'is-active' : ''} aria-hidden={index !== activeIndex}>
                {copy(`${key}.description`)}
              </p>
            ))}
          </div>
        </footer>
      </div>
    </section>
  );
}
