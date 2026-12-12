import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, ClipboardList, Compass, FileText, Share2 } from 'lucide-react';
import AboutGuideDemo from './AboutGuideDemo.jsx';
import './about-map-guide.css';

const phases = [
  { name: ["准备", "Plan"], Icon: ClipboardList, steps: [
    { id: 'create', title: ["建立项目和地图", "Create a project and map"],
      body: ["在首页创建项目，然后点「创建新地图」。选择项目，填写能说明调查地点和主题的名称。", "Create a project on the home page, then create a map in that project. Name it after your study area and topic."] },
    { id: 'basemap', title: ["选择底图", "Choose a basemap"],
      body: ["打开地图左下角的底图选择器，比较标准与浅色底图。通过「区域底色」「道路与路名」决定保留哪些背景细节。", "Open the basemap picker at the lower left. Compare Standard and Light, then toggle area fills and roads to suit your study."] },
  ] },
  { name: ["采集", "Collect"], Icon: Compass, steps: [
    { id: 'layers', title: ["按主题建立图层", "Organize layers"],
      body: ["点「添加图层」，分别命名为观察地点、步行路线和调查范围。记录前先选中目标图层。", "Add layers for observations, walking routes, and study areas. Select the destination layer before recording."] },
    { id: 'mark', title: ["标记观察地点", "Mark an observation"],
      body: ["搜索「苏州河梦清园」定位，在地点图层选「添加标记」，点击地图并保存名称。", "Search for Mengqing Garden on Suzhou Creek. Select the observations layer, place a marker, and save its name."] },
    { id: 'draw', title: ["记录路线与范围", "Trace routes and areas"],
      body: ["在路线图层逐点绘制步行路线。在范围图层使用多边形，回到起点闭合调查边界。下方可用「完成」保存演示里的线和面。", "Trace your walk point by point in the route layer. In the area layer, close a polygon at its first vertex. Use Finish to save the line or area in the demo."] },
  ] },
  { name: ["整理", "Compose"], Icon: FileText, steps: [
    { id: 'notes', title: ["整理图文与访谈", "Compose field notes"],
      body: ["打开地点的「编辑详情」，添加文字和照片，或从「更多工具」导入 Word。用分割线区分现场记录和研究者的解读。", "Open Edit details for a place. Insert text and photos or import a Word document from More tools. Separate field notes from interpretation with a divider."] },
  ] },
  { name: ["发布", "Publish"], Icon: Share2, steps: [
    { id: 'preview', title: ["预览阅读顺序", "Preview the story"],
      body: ["在记录里向下滚动，继续阅读后面的图文。切换记录时，地图会移到对应地点。", "Scroll to keep reading the text and images. Change records to move the map to the matching location."] },
    { id: 'share', title: ["分享只读地图", "Share the map"],
      body: ["回到编辑器点「分享」，生成只读链接。复制链接，让读者浏览调查地点和附带的研究记录。", "Return to the editor, choose Share, and create a read-only link. Copy it for readers to explore your observations."] },
  ] },
];
const steps = phases.flatMap((phase) => phase.steps);

export default function AboutMapGuide({ t, lang, onCreate }) {
  const [active, setActive] = useState(() => {
    const requestedStep = new URLSearchParams(window.location.search).get('guide');
    return Math.max(0, steps.findIndex(({ id }) => id === requestedStep));
  });
  const previewRef = useRef(null);
  const en = lang === 'en';
  const locale = en ? 1 : 0;
  const step = steps[active];
  const phase = phases.find(({ steps: phaseSteps }) => phaseSteps.includes(step));
  const progressLabel = en ? `Step ${active + 1} of ${steps.length}` : `第 ${active + 1} 步，共 ${steps.length} 步`;

  useEffect(() => {
    const anchor = window.location.hash;
    if (anchor !== '#about-guide' && anchor !== '#guide-current-step') return undefined;
    const target = document.getElementById(anchor.slice(1));
    const frame = requestAnimationFrame(() => target?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, []);

  function selectStep(index) {
    setActive(index);
    if (window.matchMedia('(max-width: 720px)').matches) {
      requestAnimationFrame(() => previewRef.current?.scrollIntoView({ block: 'start' }));
    }
  }

  return <section id="about-guide" className="map-guide" aria-labelledby="map-guide-heading">
    <header className="map-guide-heading">
      <h2 id="map-guide-heading">{en ? 'Field mapping guide' : '田野调查制图指南'}</h2>
      <p>{en ? 'Follow a field study along Suzhou Creek, from planning your map to sharing your findings. Practice changes stay in this guide.' : '沿着苏州河完成一次田野记录，从建立地图到分享调查成果。演示操作会留在本页。'}</p>
    </header>
    <div className="guide-workbench">
      <nav className="guide-workflow" aria-label={en ? 'Workflow' : '制图流程'}>
        {phases.map(({ name, Icon, steps: phaseSteps }) => <section className="guide-branch" key={name[0]}>
          <h3><Icon size={16} aria-hidden="true" />{name[locale]}</h3>
          <ul>{phaseSteps.map((item) => {
            const index = steps.indexOf(item);
            return <li key={item.title[0]}>
              <button type="button" aria-current={step === item ? 'step' : undefined} aria-controls="guide-current-step" onClick={() => selectStep(index)}>
                <span className="guide-step-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                <span>{item.title[locale]}</span>
              </button>
            </li>;
          })}</ul>
        </section>)}
      </nav>
      <div className="guide-workspace" id="guide-current-step" ref={previewRef}>
        <header className="guide-instruction" aria-live="polite">
          <span className="guide-current-phase">{phase.name[locale]}</span>
          <h3>{step.title[locale]}</h3>
          <p>{step.body[locale]}</p>
        </header>
        <div className="guide-demo" aria-label={en ? 'Interactive example' : '操作演示'} role="region">
          <AboutGuideDemo step={step.id} lang={lang} />
        </div>
        <div className="guide-step-actions">
          <button type="button" disabled={active === 0} onClick={() => selectStep(active - 1)}><ChevronLeft size={16} aria-hidden="true" />{en ? 'Previous' : '上一步'}</button>
          <span className="guide-progress" aria-label={progressLabel}>{active + 1} / {steps.length}</span>
          {active < steps.length - 1
            ? <button type="button" className="guide-next" onClick={() => selectStep(active + 1)}>{en ? 'Next' : '下一步'}<ChevronRight size={16} aria-hidden="true" /></button>
            : onCreate && <button type="button" className="guide-next" onClick={onCreate}>{t('library.createMap')}<ArrowRight size={16} aria-hidden="true" /></button>}
        </div>
      </div>
    </div>
  </section>;
}
