import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, Link2 } from 'lucide-react';
import './about-map-guide.css';

// Coordinates follow the quay, courtyard entrance and stone bridge on the illustrated plate.
const stops = [[231, 595], [687, 502], [1243, 351]];
const walk = 'M231 595 L275 558 L302 513 Q344 477 400 498 C488 524 561 565 678 571 L687 502 L678 571 Q817 593 951 563 C1026 541 1100 518 1135 477 Q1153 449 1146 382 Q1187 356 1243 351';
const clamp = value => Math.max(0, Math.min(1, value));
const narrow = '(max-width: 720px)';

function readingLine(plate) {
  if (!window.matchMedia(narrow).matches) return window.innerHeight * .46;
  const top = parseFloat(getComputedStyle(plate).top) || 0;
  const belowMap = top + plate.offsetHeight;
  return belowMap + (window.innerHeight - belowMap) * .32;
}

export default function AboutMapGuide({ t, onCreate }) {
  const text = t('dashboard.aboutPage.guide');
  const [active, setActive] = useState(0);
  const guideRef = useRef(null);
  const plateRef = useRef(null);
  const stopRefs = useRef([]);

  useEffect(() => {
    const guide = guideRef.current;
    const plate = plateRef.current;
    const anchors = stopRefs.current;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let nearby = false;
    let frame = 0;
    function update() {
      frame = 0;
      const focus = readingLine(plate);
      const centers = anchors.map(anchor => {
        const box = anchor.getBoundingClientRect();
        return box.top + box.height / 2;
      });
      let progress = 0;
      for (let i = 0; i < centers.length - 1; i += 1) {
        progress += clamp((focus - centers[i]) / Math.max(1, centers[i + 1] - centers[i]));
      }
      const index = Math.min(centers.length - 1, Math.floor(progress + .08));
      setActive(index);
      const distance = motion.matches ? index : progress;
      anchors.forEach((anchor, i) => {
        anchor.parentElement.style.setProperty('--remaining', 1 - clamp(distance - i));
      });
      const drawn = motion.matches ? Number(index >= 2) : clamp((progress - 1.3) / .7);
      guide.style.setProperty('--route-remaining', 1 - drawn);
    }
    function schedule() {
      if (nearby && !frame) frame = requestAnimationFrame(update);
    }
    const observer = new IntersectionObserver(([entry]) => {
      nearby = entry.isIntersecting;
      if (nearby) update();
    }, { rootMargin: '25% 0px' });
    const resize = new ResizeObserver(schedule);
    resize.observe(guide);
    resize.observe(plate);
    observer.observe(guide);
    window.addEventListener('scroll', schedule, { passive: true });
    motion.addEventListener('change', schedule);
    const entryFrame = window.location.hash === '#about-guide'
      ? requestAnimationFrame(() => guide.scrollIntoView({ block: 'start', behavior: 'instant' }))
      : 0;
    update();
    return () => {
      cancelAnimationFrame(entryFrame);
      cancelAnimationFrame(frame);
      observer.disconnect();
      resize.disconnect();
      window.removeEventListener('scroll', schedule);
      motion.removeEventListener('change', schedule);
    };
  }, []);

  function goToStep(index) {
    const box = stopRefs.current[index].getBoundingClientRect();
    window.scrollTo({
      top: window.scrollY + box.top + box.height / 2 - readingLine(plateRef.current),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  return (
    <section id="about-guide" ref={guideRef} className="map-guide" aria-labelledby="map-guide-heading">
      <header className="map-guide-heading">
        <h2 id="map-guide-heading">{text.title}</h2>
        <p>{text.intro}</p>
      </header>
      <div className="map-guide-spread">
        <figure className="map-guide-plate" ref={plateRef}>
          <div className="map-guide-art">
            <img src="/images/about/riverside-guide.webp" alt={text.alt} width="1448" height="1086" loading="lazy" />
            <svg viewBox="0 0 1448 1086" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
              <path className="map-guide-route-bed" d={walk} pathLength="1" />
              <path className="map-guide-route" d={walk} pathLength="1" />
              {stops.map(([x, y], i) => (
                <g key={x} transform={`translate(${x} ${y})`} className={`map-guide-pin${active >= 1 ? ' is-marked' : ''}`}>
                  <circle r="12" />
                  <text x="14" y="-24" textAnchor={i === 2 ? 'end' : 'start'}>{text.stops[i]}</text>
                </g>
              ))}
            </svg>
            {active === 3 && <span className="map-guide-readonly"><Link2 size={14} aria-hidden="true" />{text.readonly}</span>}
          </div>
          <figcaption>
            <span>{text.mapName}<small>{text.illustration}</small></span>
            <nav aria-label={text.navigation}>
              <button type="button" disabled={active === 0} onClick={() => goToStep(active - 1)} aria-label={text.previous}><ArrowUp size={16} /></button>
              <span className="map-guide-counter">{String(active + 1).padStart(2, '0')} / 04</span>
              <button type="button" disabled={active === text.steps.length - 1} onClick={() => goToStep(active + 1)} aria-label={text.next}><ArrowDown size={16} /></button>
            </nav>
          </figcaption>
        </figure>
        <ol className="map-guide-steps">
          {text.steps.map(({ title, body }, index) => (
            <li key={index} className={index <= active ? 'is-visited' : ''} aria-current={active === index ? 'step' : undefined}>
              {index < text.steps.length - 1 && <svg className="map-guide-thread" viewBox="0 0 38 100" preserveAspectRatio="none" aria-hidden="true">
                <path d="M19 0 C19 24 6 31 10 52 S24 82 19 100" pathLength="1" />
                <path className="map-guide-ink" d="M19 0 C19 24 6 31 10 52 S24 82 19 100" pathLength="1" />
              </svg>}
              <span className="map-guide-station" aria-hidden="true" ref={node => { stopRefs.current[index] = node; }}>{String(index + 1).padStart(2, '0')}</span>
              <h3>{title}</h3>
              <p>{body}</p>
              {index === text.steps.length - 1 && onCreate && <button type="button" className="about-library" onClick={onCreate}>
                {t('library.createMap')}<ArrowRight size={16} aria-hidden="true" />
              </button>}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
