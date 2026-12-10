import { ArrowRight } from 'lucide-react';
import AboutMapGuide from './AboutMapGuide.jsx';
import AboutPageNav from './AboutPageNav.jsx';
import AboutOpening from './AboutOpening.jsx';
import './workspace-about.css';

const citationUrl = import.meta.env.VITE_PUBLIC_SITE_URL || 'https://github.com/Kunkun1234-1/open-my-map';

export default function WorkspaceAbout({ t, lang, onNavigate, onMenu, onCreate }) {
  const text = (zh, en) => lang === 'en' ? en : zh;
  return (
    <article className="workspace-about" aria-labelledby="workspace-about-heading">
      <AboutPageNav t={t} lang={lang} onMenu={onMenu} />
      <AboutOpening t={t} lang={lang} />
      <AboutMapGuide lang={lang} t={t} onCreate={onCreate} />
      <section id="about-manifesto" className="about-research">
        <h2>{text('关于我们', 'About us')}</h2>
        <div className="about-research-copy">
          <p>{text('2024 年，为了更好地探索如何利用网络 GIS 开展社会调研（field study）与分享研究成果，我们开始构思并制作这个工具。', 'We began developing this tool in 2024 to explore how web GIS can support field studies and the sharing of research findings.')}</p>
          <h3>{text('作者', 'Authors')}</h3>
          <dl>
            <dt>{text('王莉莉', 'Lili Wang')}</dt><dd>{text('南方科技大学社会科学中心暨社会科学高等研究院 助理教授', 'Assistant Professor, Center for Social Sciences and Institute for Advanced Studies in Social Sciences, Southern University of Science and Technology')}</dd>
            <dt>{text('王坤', 'Kun Wang')}</dt><dd>{text('南方科技大学智能制造与自动化专业 本科生', 'Undergraduate in Intelligent Manufacturing and Automation, Southern University of Science and Technology')}</dd>
          </dl>
          <h3>{text('版权说明', 'Terms of use')}</h3>
          <p>{text('本工具对外免费使用。使用时请按以下格式引用，不得用于商业用途。因服务器空间有限，若后续使用者过多，可能会设置使用限制。', 'This tool is free to use for non-commercial purposes. Please cite it as shown below. Usage limits may be introduced if demand exceeds available server capacity.')}</p>
          <p className="about-citation">Wang, L, &amp; Wang, K (2026). <i>Map Stories.</i> <a href={citationUrl}>{citationUrl}</a></p>
          <div className="about-manifesto-links">
            <a href="#about-guide">{t('dashboard.aboutPage.guide.link')}</a>
            <button type="button" className="about-library" onClick={() => onNavigate('maps')}>{t('dashboard.aboutPage.openMaps')}<ArrowRight size={16} /></button>
          </div>
        </div>
      </section>
    </article>
  );
}
