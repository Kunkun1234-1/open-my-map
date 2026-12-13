import BrandLogo from '../BrandLogo.jsx';
import { useEffect, useRef } from 'react';

export default function AboutPageNav({ t, lang, onMenu }) {
  const navRef = useRef(null);
  useEffect(() => {
    const guide = document.getElementById('about-guide');
    let lastY = Math.max(0, window.scrollY);
    function onScroll() {
      const y = Math.max(0, window.scrollY);
      if (Math.abs(y - lastY) < 6 && y > 0) return;
      const bounds = guide?.getBoundingClientRect();
      const overGuide = bounds && bounds.top < navRef.current.offsetHeight && bounds.bottom > 0;
      navRef.current.dataset.hidden = String(overGuide || (y > 60 && y > lastY));
      lastY = y;
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const menuLabel = t('dashboard.openNavigation');
  return (
    <div className="about-opening-bar" ref={navRef}>
      <button type="button" className="about-wordmark" onClick={onMenu} aria-label={menuLabel} title={menuLabel}>
        <BrandLogo lang={lang} />
      </button>
    </div>
  );
}
