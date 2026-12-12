import { useEffect, useMemo, useRef } from 'react';
import FeatureDetailContent from '../FeatureDetailContent.jsx';

const illustrations = [
  { id: 1, kind: 'image', url: '/images/about/riverside-guide.webp', original_name: 'Riverside illustration' },
  { id: 2, kind: 'image', url: '/images/about/drawing-a-route.webp', original_name: 'Route illustration' },
];
const imageCaptions = [
  ['河岸空间示意图', 'Illustration of the riverfront'],
  ['在纸质地图上复核记录顺序', 'Checking record order on a paper map'],
];
const routeNotes = [
  ['经过公园入口时，先记下能直接走到水边的位置。顺着步道往北，把看得见水面却不能靠近的地方也记下来。两类地点适合用不同的标记。', 'At the park entrance, note where visitors can reach the water. Walking north, also record the places where the river is visible but inaccessible. Use a different symbol for each kind of stop.'],
  ['把入口、步道和河湾三个观察点标在同一张图上。回看时先检查照片与地点能否对应，再按实际走访顺序整理记录。', 'Put the entrance, footpath, and river bend on the same map. Check that each image matches its location, then put the observations in the order you visited them.'],
];
const followUp = [
  ['下一段试着记录路面宽度和休息座椅的位置，看看不同人能否在这里并排通行或停留。', 'Next, record the width of the path and the location of benches. Look for places where people can walk side by side or stop.'],
  ['在记录末尾补上仍待核实的问题，下次走访可以沿同一路线继续记录。', 'Finish the record with questions to check on your next visit along the same route.'],
];

export default function GuidePreviewRecord({ observation, index, lang }) {
  const bodyRef = useRef(null);
  const locale = lang === 'en' ? 1 : 0;
  const feature = useMemo(() => {
    const image = (id) => ({
      id: `guide-image-${id}`, type: 'images',
      images: [{ attachmentId: id, width: 100, caption: imageCaptions[id - 1][locale] }],
    });
    const detailBlocks = [
      { id: 'intro', type: 'text', text: observation.body[locale] },
      image(index === 2 ? 2 : 1),
      { id: 'field-note', type: 'text', text: (index === 0 ? routeNotes[0] : followUp[index - 1])[locale] },
    ];
    if (index === 0) detailBlocks.push(
      { id: 'divider', type: 'divider', line: 'solid' },
      image(2),
      { id: 'review-note', type: 'text', text: routeNotes[1][locale] },
    );
    return { id: index + 1, name: observation.label[locale], detail_blocks: detailBlocks, attachments: illustrations };
  }, [index, locale, observation]);

  useEffect(() => {
    const body = bodyRef.current;
    if (!window.IntersectionObserver) return undefined;
    const elements = body.querySelectorAll('.feature-detail-content > *');
    const observer = new IntersectionObserver((entries) => {
      entries.filter((entry) => entry.isIntersecting).forEach(({ target }, index) => {
        target.style.setProperty('--guide-reveal-delay', `${Math.min(index, 2) * 220}ms`);
        target.classList.add('is-revealed');
        observer.unobserve(target);
      });
    }, { threshold: .1 });
    elements.forEach((element) => observer.observe(element));
    body.classList.add('has-reveal');
    return () => {
      observer.disconnect();
      body.classList.remove('has-reveal');
    };
  }, [feature]);

  return <div ref={bodyRef} className="guide-preview-content" tabIndex={0}
    role="region" aria-label={locale ? 'Read the field record' : '阅读田野记录'}>
    <FeatureDetailContent feature={feature} lang={lang} />
  </div>;
}
