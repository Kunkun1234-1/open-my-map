import { useMemo, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import AmapMap from '../AmapMap.jsx';
import './creek.css';

const phases = [
  { name: ["准备", "Plan"], steps: [
    { title: ["建立项目和地图", "Create a project and map"],
      body: ["在首页创建项目，然后点「创建新地图」。选择项目，填写能说明调查地点和主题的名称。", "Create a project on the home page, then create a map in that project. Name it after your study area and topic."] },
    { title: ["选择底图", "Choose a basemap"],
      body: ["打开地图左下角的底图选择器，比较标准与浅色底图。通过「区域底色」「道路与路名」决定保留哪些背景细节。", "Open the basemap picker at the lower left. Compare Standard and Light, then toggle area fills and roads to suit your study."] },
  ] },
  { name: ["采集", "Collect"], steps: [
    { title: ["按主题建立图层", "Organize layers"],
      body: ["点「添加图层」，分别命名为观察地点、步行路线和调查范围。记录前先选中目标图层。", "Add layers for observations, walking routes, and study areas. Select the destination layer before recording."] },
    { title: ["标记观察地点", "Mark an observation"],
      body: ["搜索「苏州河梦清园」定位，在地点图层选「添加标记」，点击地图并保存名称。", "Search for Mengqing Garden on Suzhou Creek. Select the observations layer, place a marker, and save its name."] },
    { title: ["记录路线与范围", "Trace routes and areas"],
      body: ["在路线图层逐点绘制步行路线。在范围图层使用多边形，回到起点闭合调查边界。图上的线与面是操作示例。", "Trace your walk point by point in the route layer. In the area layer, close a polygon at its first vertex. The illustrated line and area are examples."] },
  ] },
  { name: ["整理", "Compose"], steps: [
    { title: ["整理图文与访谈", "Compose field notes"],
      body: ["打开地点的「编辑详情」，添加文字和照片，或从「更多工具」导入 Word。用分割线区分现场记录和研究者的解读。", "Open Edit details for a place. Insert text and photos or import a Word document from More tools. Separate field notes from interpretation with a divider."] },
  ] },
  { name: ["发布", "Publish"], steps: [
    { title: ["预览阅读顺序", "Preview the story"],
      body: ["保存后点「预览」，用上一条和下一条检查图文、地点顺序和地图视角。", "Save and open Preview. Move between records to check their order, text, photographs, and map framing."] },
    { title: ["分享只读地图", "Share the map"],
      body: ["回到编辑器点「分享」，生成只读链接。复制链接，让读者浏览调查地点和附带的研究记录。", "Return to the editor, choose Share, and create a read-only link. Copy it for readers to explore your observations."] },
  ] },
];
const steps = phases.flatMap((phase) => phase.steps);

const point = [121.4537, 31.2528];
const route = [point, [121.4562, 31.2534], [121.4581, 31.2545]];
const ring = [[121.4527,31.2521],[121.4546,31.2521],[121.4546,31.2535],[121.4527,31.2535],[121.4527,31.2521]];
function guideMap(index, en) {
  const features = [];
  if (index >= 3) features.push({ id: 1, name: en ? 'Mengqing Garden' : '苏州河梦清园', type: 'Point', geometry: { type: 'Point', coordinates: point }, style: { color: '#326d5b' } });
  if (index >= 4) {
    features.push({ id: 2, name: en ? 'Example walk' : '步行示例', type: 'LineString', geometry: { type: 'LineString', coordinates: route }, style: { color: '#9a513f', weight: 4 } });
    features.push({ id: 3, name: en ? 'Example study area' : '调查范围示例', type: 'Polygon', geometry: { type: 'Polygon', coordinates: [ring] }, style: { color: '#326d5b', fillColor: '#609f80', fillOpacity: .25 } });
  }
  return { id: 'about-guide', center_lng: 121.455, center_lat: 31.253, zoom: 15, base_map: index >= 1 ? 'terrain' : 'standard', layers: [{ id: 1, visible: true, style: {}, features }] };
}

export default function CreekMapGuide({ t, lang, onCreate }) {
  const [active, setActive] = useState(0);
  const en = lang === 'en';
  const locale = en ? 1 : 0;
  const map = useMemo(() => guideMap(active, en), [active, en]);
  const step = steps[active];
  return <section className="creek-map-guide" aria-labelledby="creek-map-guide-heading">
    <header className="creek-map-guide-heading"><h2 id="creek-map-guide-heading">{en ? 'Field mapping guide' : '田野调查制图指南'}</h2></header>
    <div className="creek-guide-workbench">
      <nav aria-label={en ? 'Workflow' : '制图流程'}>
        {phases.map((phase) => <section className="creek-guide-branch" key={phase.name[0]}>
          <h3>{phase.name[locale]}</h3>
          <ul>{phase.steps.map((item) => <li key={item.title[0]}>
            <button type="button" aria-current={step === item ? 'step' : undefined} onClick={() => setActive(steps.indexOf(item))}>{item.title[locale]}</button>
          </li>)}</ul>
        </section>)}
      </nav>
      <div className="creek-guide-workspace">
        <AmapMap className="creek-guide-live-map" mapData={map} poiEnabled={false} basemapHotspots={false} />
        <div className="creek-guide-instruction" aria-live="polite"><h3>{active + 1}. {step.title[locale]}</h3><p>{step.body[locale]}</p></div>
        <div className="creek-guide-step-actions">
          <button type="button" disabled={active === 0} onClick={() => setActive(active - 1)}><ChevronLeft size={15}/>{en ? 'Previous' : '上一步'}</button>
          {active < steps.length - 1 ? <button type="button" onClick={() => setActive(active + 1)}>{en ? 'Next' : '下一步'}<ChevronRight size={15}/></button> : onCreate && <button type="button" onClick={onCreate}>{t('library.createMap')}<ArrowRight size={15}/></button>}
        </div>
      </div>
    </div>
  </section>;
}
