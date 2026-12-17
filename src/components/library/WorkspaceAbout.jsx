import { useEffect, useRef } from 'react';
import AboutDisclaimer from './AboutDisclaimer.jsx';
import AboutMapGuide from './AboutMapGuide.jsx';
import AboutPageNav from './AboutPageNav.jsx';
import AboutOpening from './AboutOpening.jsx';
import './workspace-about.css';

const citationUrl = import.meta.env.VITE_PUBLIC_SITE_URL || 'https://www.mapstory.site';

export default function WorkspaceAbout({ t, lang, onMenu }) {
  const text = (zh, en) => lang === 'en' ? en : zh;
  const copy = key => t(`dashboard.aboutPage.${key}`);
  const introRef = useRef(null);
  useEffect(() => {
    const intro = introRef.current;
    const observer = new IntersectionObserver(([entry]) => {
      intro.classList.toggle('is-reading', entry.isIntersecting);
    }, { threshold: .12 });
    observer.observe(intro);
    const section = window.location.hash.slice(1);
    if (['about-guide', 'guide-atlas', 'about-manifesto', 'about-research'].includes(section)) {
      document.getElementById(section)?.scrollIntoView();
    }
    return () => observer.disconnect();
  }, []);
  return (
    <article className="workspace-about" aria-labelledby="workspace-about-heading">
      <AboutPageNav t={t} lang={lang} onMenu={onMenu} />
      <AboutOpening t={t} lang={lang} />
      <section id="about-manifesto" ref={introRef} className="about-manifesto" aria-labelledby="about-intro-heading">
        <div className="about-manifesto-spread">
          <h2 id="about-intro-heading">{copy('title').split('\n').map(line => (
            <span key={line}><b>{line}</b></span>
          ))}</h2>
          <div className="about-drawing">
            <img src="/images/about/drawing-a-route.webp" alt="" width="1536" height="1024" loading="lazy" />
            <svg viewBox="0 0 760 507" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
              <path pathLength="1" d="M283 338 C300 330 318 340 330 331 C342 323 337 297 353 282 Q360 277 365 272" />
              <circle cx="283" cy="338" r="3.2" />
            </svg>
          </div>
          <div className="about-manifesto-note">
            <p>{copy('intro')}</p>
          </div>
        </div>
      </section>

      <AboutMapGuide lang={lang} t={t} />
      <section id="about-research" className="about-research">
        <h2>{text('关于我们', 'About us')}</h2>
        <div className="about-research-copy">
          <p>{text('2024 年，为了更好地探索如何利用网络 GIS 开展社会调研（field study）与分享研究成果，我们开始构思并制作这个工具。', 'We began developing this tool in 2024 to explore how web GIS can support field studies and the sharing of research findings.')}</p>
          <h3>{text('作者', 'Authors')}</h3>
          <dl>
            <dt>{text('王莉莉', 'Lili Wang')}</dt><dd>{text('南方科技大学社会科学中心暨社会科学高等研究院 助理教授', 'Assistant Professor, Center for Social Sciences and Institute for Advanced Studies in Social Sciences, Southern University of Science and Technology')}</dd>
            <dt>{text('王坤', 'Kun Wang')}</dt><dd>{text('南方科技大学智能制造与自动化专业 本科生', 'Undergraduate in Intelligent Manufacturing and Automation, Southern University of Science and Technology')}</dd>
          </dl>
          <p>{text('联系邮箱', 'Contact email')} <a href="mailto:wangll3@sustech.edu.cn">wangll3@sustech.edu.cn</a></p>
          <h3>{text('致谢', 'Acknowledgments')}</h3>
          <p>{text(
            '本项目受国家自然科学基金青年基金项目《设施-社会视角下城市轨道交通的“再地方”：表征、机制与效应》和深圳市高等院校稳定支持计划面上项目《移动性视角下临深地区跨城通勤者的社会-空间实践：特征、逻辑与意义》资助。特此致谢。',
            'We gratefully acknowledge support from the Young Scientists Fund of the National Natural Science Foundation of China for “‘Re-placing’ Urban Rail Transit from an Infrastructure–Society Perspective: Representations, Mechanisms and Effects” and from the Shenzhen Stable Support Program for Higher Education Institutions for the general project “Socio-Spatial Practices of Cross-City Commuters in Areas Bordering Shenzhen: Characteristics, Logic and Meaning from a Mobilities Perspective.”',
          )}</p>
          <h3>{text('版权说明', 'Copyright and citation')}</h3>
          <p>{text(
            '本工具对外免费开放使用，仅限非商业用途，包括个人学习、研究、欣赏，以及不以营利为目的的教学、学术交流等。使用本工具时，请按照以下格式进行引用。因服务器空间有限，若后续使用人数过多，可能会设置使用限制，敬请理解。',
            'This tool is freely available for non-commercial use only, including personal study, research and enjoyment, as well as non-profit teaching and academic exchange. Please cite the tool in the format below. If the number of users grows beyond our server’s storage capacity, we may need to introduce usage limits. Thank you for your understanding.',
          )}</p>
          <p className="about-citation">{lang === 'en'
            ? <>Wang, L., &amp; Wang, K. (2026). <i>Mapstory.</i> <a href={citationUrl}>{citationUrl}</a></>
            : <>王莉莉, 王坤. Mapstory[EB/OL]. (2026) [引用日期]. <a href={citationUrl}>{citationUrl}</a>.</>}
          </p>
          <AboutDisclaimer lang={lang} />
        </div>
      </section>
    </article>
  );
}
