export default function BrandLogo({ lang, className, alt = '' }) {
  return <img className={className} src={lang === 'en' ? '/images/map-story-logo-en.webp' : '/images/map-talk-logo-zh.svg'}
    width="1706" height="481" alt={alt} />;
}
