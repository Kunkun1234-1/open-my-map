import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import AboutMapGuide from './AboutMapGuide.jsx';
import AboutFilmIndex from './AboutFilmIndex.jsx';
import AboutPageNav from './AboutPageNav.jsx';
import AboutOpening from './AboutOpening.jsx';
import LibraryDialog from './LibraryDialog.jsx';
import './workspace-about.css';

const heroImage = '/images/about/coastal-road.webp';
const contactEmail = 'hello@maptalk.example';

export default function WorkspaceAbout({ t, lang, onNavigate, onMenu, onCreate }) {
  const [filmStart, setFilmStart] = useState(null);
  const [filmFailed, setFilmFailed] = useState(false);
  const playButtonRef = useRef(null);
  const copy = (key) => t(`dashboard.aboutPage.${key}`);

  const introRef = useRef(null);
  useEffect(() => {
    const intro = introRef.current;
    const observer = new IntersectionObserver(([entry]) => {
      intro.classList.toggle('is-reading', entry.isIntersecting);
    }, { threshold: .12 });
    observer.observe(intro);
    return () => observer.disconnect();
  }, []);

  function playFilm(start, trigger) {
    playButtonRef.current = trigger;
    setFilmFailed(false);
    setFilmStart(start);
  }

  function closeFilm() {
    setFilmStart(null);
    requestAnimationFrame(() => playButtonRef.current?.focus({ preventScroll: true }));
  }

  return (
    <article className="workspace-about" aria-labelledby="workspace-about-heading">
      <AboutPageNav t={t} lang={lang} onMenu={onMenu} />
      <AboutOpening t={t} lang={lang} />
      <section id="about-manifesto" ref={introRef} className="about-manifesto" aria-labelledby="about-intro-heading">
        <div className="about-manifesto-spread">
          <h2 id="about-intro-heading">{copy('title').split('\n').map(line => (
            <span key={line}><b>{line}</b></span>
          ))}</h2>
          <button type="button" className="about-film-preview" aria-label={copy('film')}
            onClick={event => playFilm(0, event.currentTarget)}>
            <span className="about-drawing">
              <img src="/images/about/drawing-a-route.webp" alt="" width="1536" height="1024" loading="lazy" />
              <svg viewBox="0 0 760 507" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
                <path pathLength="1" d="M283 338 C300 330 318 340 330 331 C342 323 337 297 353 282 Q360 277 365 272" />
                <circle cx="283" cy="338" r="3.2" />
              </svg>
            </span>
          </button>
          <div className="about-manifesto-note">
            <p>{copy('intro')}</p>
            <div className="about-manifesto-links">
              <button type="button" className="about-library" onClick={() => onNavigate('maps')}>
                {copy('openMaps')}<ArrowRight size={17} aria-hidden="true" />
              </button>
              <a className="about-guide-jump" href="#about-guide">{copy('guide.link')}</a>
            </div>
          </div>
        </div>
      </section>

      <AboutFilmIndex t={t} onPlay={playFilm} />

      <AboutMapGuide t={t} onCreate={onCreate} />

      <footer className="about-contact" id="workspace-about-contact">
        <h2>{copy('contact')}</h2>
        <div><a href={`mailto:${contactEmail}`}>{contactEmail} <ArrowUpRight size={14} aria-hidden="true" /></a>
          <small>{copy('exampleEmail')}</small>
        </div>
      </footer>

      {filmStart !== null && <LibraryDialog title={copy('filmTitle')} closeLabel={t('common.close')} onClose={closeFilm}>
        <video className="about-film" src="/images/about/field-film.mp4" poster={heroImage} aria-label={copy('filmTitle')}
          controls autoPlay playsInline onLoadedMetadata={event => { event.currentTarget.currentTime = filmStart; }} onError={() => setFilmFailed(true)} />
        {filmFailed && <p role="alert">{copy('filmError')}</p>}
      </LibraryDialog>}
    </article>
  );
}
