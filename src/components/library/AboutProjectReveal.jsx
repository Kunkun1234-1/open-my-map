import { useEffect, useId, useRef } from 'react';

// The M's upper notch and lower openings flatten into the photo's top and bottom edges.
const contour = 'M2 5 L29 5 L50 43 L71 5 L98 5 L98 9 Q92 10 92 15 L92 85 Q92 91 98 92 L98 96 L65 96 L65 92 Q71 91 71 85 L71 42 L50 78 L46 78 L25 42 L25 85 Q25 91 32 92 L32 96 L2 96 L2 92 Q8 91 8 85 L8 15 Q8 10 2 9 Z';
const rectangle = 'M0 0 L27 0 L50 0 L73 0 L100 0 L100 4 Q100 9 100 15 L100 85 Q100 91 100 95 L100 100 L85 100 L80 100 Q77 100 75 100 L70 100 L52 100 L47 100 L30 100 L25 100 Q22 100 19 100 L15 100 L0 100 L0 95 Q0 91 0 85 L0 15 Q0 9 0 4 Z';
const numbers = /-?\d+(?:\.\d+)?/g;
const start = contour.match(numbers).map(Number);
const end = rectangle.match(numbers).map(Number);

function phase(value, from, to) {
  const p = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return p * p * (3 - 2 * p);
}

function openingPath(amount) {
  if (amount <= 0) return contour;
  if (amount >= 1) return rectangle;
  let i = 0;
  return contour.replace(numbers, () => {
    const coordinate = start[i] + (end[i] - start[i]) * amount;
    i += 1;
    return coordinate.toFixed(2);
  });
}

export default function AboutProjectReveal({ onReady }) {
  const svgRef = useRef(null);
  const pathRef = useRef(null);
  const shapeRef = useRef(null);
  const id = useId();
  const shapeId = `letter-${id}`;
  const maskId = `window-${id}`;

  useEffect(() => {
    const svg = svgRef.current;
    const stage = svg.parentElement;
    const section = stage.parentElement;
    const simple = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let nearby = false;
    let lastReady;
    function paint() {
      frame = 0;
      const { top, height } = section.getBoundingClientRect();
      const width = stage.clientWidth;
      const stageHeight = stage.clientHeight;
      const travel = Math.max(1, height - stageHeight);
      const p = simple.matches ? 1 : Math.max(0, Math.min(1, -top / travel));
      const ink = phase(p, .06, .28);
      const expand = phase(p, .32, .77);
      const type = phase(p, .79, .98);
      const glyphHeight = Math.min(stageHeight * .73, width * .77);
      const glyphWidth = glyphHeight * 1.07;
      const w = glyphWidth + (width + 4 - glyphWidth) * expand;
      const h = glyphHeight + (stageHeight + 4 - glyphHeight) * expand;
      svg.setAttribute('viewBox', `0 0 ${width} ${stageHeight}`);
      const placement = `translate(${(width - w) / 2} ${(stageHeight - h) / 2}) scale(${w / 100} ${h / 100})`;
      shapeRef.current.setAttribute('transform', placement);
      pathRef.current.setAttribute('d', openingPath(expand));
      svg.style.setProperty('--photo-ink', ink);
      svg.style.setProperty('--outline-ink', 1 - phase(p, .09, .28));
      svg.style.setProperty('--undrawn', 1 - phase(1 - top / stageHeight, .12, .88));
      stage.style.setProperty('--reveal-type', type);
      stage.style.setProperty('--reveal-offset', `${(1-type)*22}px`);
      const ready = type >= .995;
      if (lastReady !== ready) {
        lastReady = ready;
        onReady(ready);
      }
    }
    function schedule() {
      if (nearby && !frame) frame = requestAnimationFrame(paint);
    }
    const observer = new IntersectionObserver(([entry]) => {
      nearby = entry.isIntersecting;
      paint();
    }, { rootMargin: '50% 0px' });
    const resize = new ResizeObserver(paint);
    resize.observe(stage);
    resize.observe(section);
    observer.observe(section);
    simple.addEventListener('change', paint);
    window.addEventListener('scroll', schedule, { passive: true });
    paint();
    return () => {
      observer.disconnect();
      resize.disconnect();
      simple.removeEventListener('change', paint);
      window.removeEventListener('scroll', schedule);
      cancelAnimationFrame(frame);
    };
  }, [onReady]);

  return (
    <svg ref={svgRef} className="about-portal" aria-hidden="true" focusable="false">
      <defs>
        <path id={shapeId} ref={pathRef} d={contour} pathLength="1" />
        <g id={`position-${id}`} ref={shapeRef}>
          <use href={`#${shapeId}`} />
        </g>
        <mask id={maskId} x="0" y="0" width="100%" height="100%" maskUnits="userSpaceOnUse">
          <rect width="100%" height="100%" fill="white" />
          <use href={`#position-${id}`} fill="black" opacity="var(--photo-ink, 0)" />
        </mask>
      </defs>
      <rect width="100%" height="100%" fill="var(--paper)" mask={`url(#${maskId})`} />
      <g fill="none" stroke="currentColor" opacity="var(--outline-ink, 1)" strokeDasharray="1" strokeDashoffset="var(--undrawn, 0)">
        <use href={`#position-${id}`} strokeWidth=".23" />
      </g>
    </svg>
  );
}
