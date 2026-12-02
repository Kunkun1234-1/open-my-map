import { useEffect, useRef, useState } from 'react';
import './about-film-index.css';

const shots = [
  { image: '/images/about/coastal-road.webp', start: 0, ink: '#f8e2ce', stagger: '-7%' },
  { image: '/images/default-covers/rice-terraces.webp', start: 3.8, ink: '#ffe0ab', stagger: '8%' },
  { image: '/images/default-covers/train-window.webp', start: 7.3, ink: '#b4fbf3', stagger: '-2%' },
  { image: '/images/default-covers/coastal-cliffs.webp', start: 10.9, ink: '#fee2ce', stagger: '5%' },
];

export default function AboutFilmIndex({ t, onPlay }) {
  const [selected, setSelected] = useState(0);
  const sectionRef = useRef(null);
  const firstRow = useRef(null);
  const copy = key => t(`dashboard.aboutPage.${key}`);
  const titles = copy('shots');
  const captions = copy('shotCaptions');
  const current = shots[selected];

  function centerRow(index) {
    const section = sectionRef.current;
    const step = firstRow.current?.offsetHeight || 0;
    window.scrollTo({ top: window.scrollY + section.getBoundingClientRect().top + index * step, behavior: 'instant' });
  }

  useEffect(() => {
    const section = sectionRef.current;
    const row = firstRow.current;
    let frame = 0;
    let nearby = false;
    function update() {
      frame = 0;
      const step = row.getBoundingClientRect().height;
      if (!step) return;
      const offset = Math.min(step * (shots.length - 1), Math.max(0, -section.getBoundingClientRect().top));
      section.style.setProperty('--list-offset', `${offset}px`);
      setSelected(Math.round(offset / step));
    }
    function schedule() {
      if (nearby && !frame) frame = requestAnimationFrame(update);
    }
    const observer = new IntersectionObserver(([entry]) => {
      nearby = entry.isIntersecting;
      if (nearby) update();
    }, { rootMargin: '40% 0px' });
    const resize = new ResizeObserver(update);
    observer.observe(section);
    resize.observe(row);
    window.addEventListener('scroll', schedule, { passive: true });
    update();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      observer.disconnect();
      resize.disconnect();
    };
  }, []);

  return (
    <section ref={sectionRef} id="about-film-index" className="about-film-index"
      style={{ '--intervals': shots.length - 1 }} aria-label={copy('filmIndex')}>
      <div className="about-film-stage">
        <button className="about-film-poster" type="button" aria-label={`${titles[selected]} · ${copy('film')}`}
          onClick={event => onPlay(current.start, event.currentTarget)}>
          {shots.map(({ image }, index) => (
            <img key={image} src={image} loading="lazy" alt="" className={index === selected ? 'is-current' : ''} />
          ))}
          <span className="about-poster-caption">{captions[selected]}</span>
        </button>
        {shots.map(({ start, image, ink, stagger }, index) => (
          <button key={image} type="button" ref={index === 0 ? firstRow : undefined}
            className={`about-index-line${index === selected ? ' is-current' : ''}`}
            style={{ '--row': index, '--overprint': ink, '--stagger': stagger }} aria-current={index === selected ? 'true' : undefined}
            aria-label={`${copy('film')} · ${titles[index]}`}
            onFocus={event => { if (event.currentTarget.matches(':focus-visible')) centerRow(index); }}
            onClick={event => onPlay(start, event.currentTarget)}>
            <span className="about-index-name"><small>{String(index + 1).padStart(2, '0')}</small>{titles[index]}</span>
            {index === selected && <span aria-hidden="true" className="about-overprint">
              <span className="about-index-name"><small>{String(index + 1).padStart(2, '0')}</small>{titles[index]}</span>
            </span>}
          </button>
        ))}
      </div>
    </section>
  );
}
