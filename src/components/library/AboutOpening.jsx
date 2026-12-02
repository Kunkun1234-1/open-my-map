import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

const motionQuery = '(prefers-reduced-motion: reduce)';
const portraitQuery = '(max-aspect-ratio: 1/1)';

export default function AboutOpening({ t, lang }) {
  const stageRef = useRef(null);
  const videoRef = useRef(null);
  const [portrait, setPortrait] = useState(() => window.matchMedia(portraitQuery).matches);
  const reel = portrait ? '/images/about/ferry-portrait' : '/images/about/ferry';
  const [playing, setPlaying] = useState(() => !window.matchMedia(motionQuery).matches);
  const [available, setAvailable] = useState(true);
  const words = t('dashboard.aboutPage.words');

  useEffect(() => {
    const viewport = window.matchMedia(portraitQuery);
    const change = () => setPortrait(viewport.matches);
    viewport.addEventListener('change', change);
    return () => viewport.removeEventListener('change', change);
  }, []);

  useEffect(() => {
    const preference = window.matchMedia(motionQuery);
    const change = () => setPlaying(!preference.matches);
    preference.addEventListener('change', change);
    return () => preference.removeEventListener('change', change);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    const video = videoRef.current;
    let visible = true;
    let frame = 0;
    let cancelled = false;
    function updatePosition() {
      frame = 0;
      const bounds = stage.getBoundingClientRect();
      const progress = Math.max(0, Math.min(bounds.height, -bounds.top));
      stage.style.setProperty('--travel', `${progress}px`);
    }
    function onScroll() {
      if (visible && !frame) frame = requestAnimationFrame(updatePosition);
    }
    function sync() {
      if (playing && visible && !document.hidden) {
        video.play().catch(error => {
          if (!cancelled && error.name === 'NotAllowedError') setPlaying(false);
        });
      } else video.pause();
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) updatePosition();
      sync();
    });
    observer.observe(stage);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelled = true;
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
      video.pause();
    };
  }, [playing, reel]);

  return (
    <header className="about-opening" ref={stageRef}>
      <div className="about-projection" aria-hidden="true">
        <video ref={videoRef} poster={`${reel}.webp`} src={`${reel}.mp4`} muted playsInline loop
          preload="metadata" onLoadedData={() => setAvailable(true)} onError={() => setAvailable(false)} />
      </div>
      <h1 id="workspace-about-heading" className="about-opening-type" aria-label={words.join(lang === 'en' ? ' ' : '')}>
        {words.map((word, i) => <span key={i} aria-hidden="true"><b>{word}</b></span>)}
      </h1>
      {available && <button type="button" className="about-motion-toggle"
        aria-label={t(`dashboard.aboutPage.${playing ? 'pause' : 'resume'}`)} onClick={() => setPlaying(!playing)}>
        {playing ? <Pause size={14} /> : <Play size={14} />}
      </button>}
    </header>
  );
}
