import { historyRecords, sources } from './shennan-records.js';
import { toStorageLngLat } from '../../amap.js';
import { polygonGeometry } from '../editor/shape-drawing.js';
import { east, west } from './shennan-alignment.js';

// Centroids and intersections from the same WGS84 extract as the road.
// Area rings are editorial sketches on the GCJ-02 basemap.
const position = ([lng, lat]) => toStorageLngLat(lng, lat);
const fields = ['year', 'period', 'source', 'sourceName', 'date', 'caption', 'credit', 'photoSource', 'locationNote', 'geographicSource'];
const columns = fields.map(name => ({ id: 'col_' + name, name }));
const properties = row => Object.fromEntries(columns.map(({ name, id }) => [id, row[name] ?? '']));

export function shennanMap(lang) {
  const t = (zh, en) => lang === 'en' ? en : zh;
  const records = historyRecords(lang);
  const locationNote = t('依现今道路和地名定位，片区为示意。里程据史料，非图上测距。', 'Modern reference locations and approximate areas. Historical distances are not measured from the map.');
  const geographicSource = '© OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright';
  const periods = [
    {
      period: '1979–1987', title: t('十里长街', 'Ten Li Long Street'), color: '#a63c20', length: '6.8',
      result: t('从蔡屋围到上步的 2.1 公里柏油路，逐步延伸为新秀立交至上海宾馆的「十里长街」。', 'The 2.1 km street from Caiwuwei to Shangbu grew into a continuous road from Xinxiu Interchange to Shanghai Hotel.'),
      line: t('1987 · 新秀立交至上海宾馆', '1987 · Xinxiu to Shanghai Hotel'), path: east, source: sources.street,
      area: t('上步工业区一带', 'Shangbu industrial area'), areaYear: 1980, areaSource: sources.engineer,
      areaText: t('上步工业区是首段柏油路西端的地名参照。色块仅标出这一带。', 'The industrial district locates the western end of the first paved section. The tint indicates the vicinity.'),
      ring: [[114.082, 22.5408], [114.083, 22.5474], [114.0919, 22.548], [114.0946, 22.541]],
    },
    {
      period: '1988–1995', title: t('西连南头', 'West to Nantou'), color: '#106359', length: '25.6',
      result: t('大道向西接通南头。到 1994 年，全线长 25.6 公里，沿途与 48 条南北向市政道路相交。', 'The boulevard reached Nantou. By 1994, it ran for 25.6 km and crossed 48 north–south municipal roads.'),
      line: t('至 1994 · 新秀立交至南头', 'By 1994 · Xinxiu to Nantou'), path: [...east, ...west], source: sources.archives,
      area: t('华侨城景区一带', 'OCT park district'), areaYear: 1989, areaSource: sources.park,
      areaText: t('锦绣中华开园后，深圳湾畔的这一段成了游客的目的地。色块仅表示景区周边。', 'The park opening brought visitors to this part of Shenzhen Bay. The tint shows the general vicinity.'),
      ring: [[113.978, 22.5352], [113.987, 22.5329], [113.994, 22.5322], [113.991, 22.5257], [113.98, 22.5265]],
    },
  ];
  const layers = periods.map(({ period, title, color, length, result, line, path, source, area, areaYear, areaSource, areaText, ring }, index) => {
    const points = records.filter(({ year }) => year >= Number(period.slice(0, 4)) && year <= Number(period.slice(-4))).map(record => {
      const id = record.year;
      const caption = [record.date, record.caption, record.credit].join(' · ');
      const photo = { id, kind: 'image', url: `/images/about/${record.image}.webp`, original_name: caption };
      return {
        id, name: record.year + ' · ' + record.place, address: record.place, description: record.history,
        type: 'Point', geometry: { type: 'Point', coordinates: [...record.at] },
        record, style: { color, icon: record.icon }, properties: properties({ ...record, period, locationNote, geographicSource }),
        attachments: [photo],
        detail_blocks: [
          { id: 'history', type: 'text', text: record.history },
          { id: 'photo', type: 'images', images: [{ attachmentId: photo.id, caption }] },
          { id: 'annotations', type: 'text', text: record.marks.map(mark => mark.name + ' · ' + mark.note).join('\n') },
          { id: 'source', type: 'text', text: record.sourceName + ' · ' + record.source },
        ],
      };
    });
    const route = {
      id: 100 + index, type: 'LineString', name: line, description: result + ' ' + locationNote,
      geometry: { type: 'LineString', coordinates: path.map(point => [...point]) },
      style: { color, weight: index ? 6 : 5, opacity: .9, arrowDirection: 55 },
      properties: properties({ period, year: index ? 1994 : 1987, source, locationNote, geographicSource }),
    };
    const zone = {
      id: 200 + index, type: 'Polygon', name: area, description: areaText + ' ' + locationNote,
      geometry: polygonGeometry(ring.map(position)),
      style: { color, fillColor: color, fillOpacity: .23, weight: 2 },
      properties: properties({ period, year: areaYear, source: areaSource, locationNote }),
    };
    return {
      id: index + 1, name: period + ' · ' + title, visible: true, period, title, result, color, length,
      style: { color }, columns, features: [...points, route, zone],
    };
  });
  const [center_lng, center_lat] = position([114.035, 22.539]);
  return {
    id: 'shennan-guide', name: t('深南大道 · 1979–1995', 'Shennan Boulevard · 1979–1995'),
    description: t('深圳城市史 · 从蔡屋围到南头', 'Shenzhen history · From Caiwuwei to Nantou'),
    center_lng, center_lat, zoom: 11, visibility: 'private', base_map: 'terrain',
    base_map_features: ['bg', 'road', 'building'], layers,
  };
}

export const pinScenes = ['cai', 'shangbu', 'hotel', 'rail'];
export function lessonFor(id) {
  return ({
    1980: 'cai', 1982: 'shangbu', 1985: 'hotel', 1987: 'rail',
    1989: 'second', 1992: 'second', 1993: 'second', 1995: 'second',
    100: 'vertices', 101: 'extend', 200: 'tint', 201: 'outline',
  })[id];
}

// Reference state after each operation, independent of the in-progress editor
// scene. Neither the reference nor the demonstration changes an account map.
export function lessonReference(map, chapter, scene, preferredYear) {
  const [early, late] = map.layers;
  const events = map.layers.flatMap(layer => layer.features.filter(f => f.record));
  const pin = pinScenes.indexOf(scene);
  const year = pin >= 0 ? events[pin].id
    : chapter === 6 ? preferredYear ?? 1987
    : scene === 'second' ? (preferredYear >= 1989 ? preferredYear : 1989)
    : scene === 'extend' ? 1992
    : chapter === 5 ? (scene === 'tint' ? 1982 : 1989)
    : [1980, 1985, 1993, 1987, 1987, 1989, 1987, 1995][chapter];
  const event = events.find(e => e.id === year) ?? events[0];
  const eastOnly = [1, 3, 4].includes(chapter);
  const park = ['shape', 'outline', 'saveArea'].includes(scene);
  const route = (eastOnly ? early : late).features.find(f => f.type === 'LineString');
  const extent = park ? late.features.find(f => f.type === 'Polygon').geometry.coordinates[0]
    : route.geometry.coordinates;
  let layers = map.layers;
  if (eastOnly) {
    const features = chapter === 1 ? [event] : early.features.slice(0, pin >= 0 ? pin + 1 : chapter === 4 ? 5 : 4);
    layers = [{ ...early, features }, { ...late, visible: false }];
  } else if (chapter === 5 || scene === 'compare') {
    const next = { second: 'extend', extend: 'shape', outline: 'saveArea' }[scene] ?? scene;
    layers = sceneMap(map, next, chapter).layers;
  }
  return { view: { ...map, layers }, event, extent };
}

export function guideSteps(lang, sourceEvent) {
  const text = (zh, en) => lang === 'en' ? en : zh;
  const bridge = !sourceEvent || sourceEvent.id === 1987;
  const action = (scene, target, zh, en) => ({ scene, target, label: text(zh, en) });
  return [
    {
      label: text('建地图', 'Create'), title: text('给这段历史定一个起止年', 'Choose a time span'),
      actions: [
        action('home', '.workspace-hero-actions .dashboard-primary', '在首页点「创建新地图」。需要新项目时，可把它命名为「深圳城市史」。', 'Choose Create map on Home. Name a new project “Shenzhen history” if needed.'),
        action('name', '.dialog-form input', '地图取名「深南大道 · 1979–1995」。从开工写到地王大厦封顶。', 'Name the map “Shennan Boulevard · 1979–1995”, from the first roadworks to the topping out of Diwang Tower.'),
        action('create', '.dialog-form .dashboard-primary', '选好项目，点「创建新地图」。新地图里已有一个空图层。', 'Choose a project and create the map. It starts with one empty layer.'),
      ],
      tip: text('先确定要讲的变化。这里从一段柏油路讲起，最后回到同一街区的天际线。', 'Start with a change you want to show. Here we begin with asphalt and end with the skyline in the same district.'),
    },
    {
      label: text('选底图', 'Basemap'), title: text('用上海宾馆找到两期的交界', 'Locate the turning point'),
      actions: [
        action('search', '.search-submit', '搜索「深圳上海宾馆」，核对深南中路 3032 号。这里是早期长街的西端。', 'Search for 深圳上海宾馆 at 3032 Shennan Middle Road, the western end of the early street.'),
        action('base', '.map-basemap-current', '缩小到能同时看见西边的南头和东边的新秀立交。点左下角的底图。', 'Zoom out to include Nantou and Xinxiu. Open the basemap picker at bottom left.'),
        action('light', '.map-basemap-mode:nth-child(3)', '选择「浅色」，保留道路与路名，关掉高德兴趣点。', 'Select Light, retain roads and road names, and hide AMap points of interest.'),
      ],
      tip: text('今天的底图只用来找位置。对没有历史测绘依据的路段和片区，注明“示意”。', 'Use today’s map for orientation. Label approximate routes and districts as illustrative.'),
    },
    {
      label: text('分年代', 'Periods'), title: text('用两个图层保存两期历史', 'Make one layer for each period'),
      actions: [
        action('rename', '.layer-name', '双击「无标题图层」，改成「1979–1987 · 十里长街」。', 'Rename the untitled layer “1979–1987 · Ten Li Long Street”.'),
        action('layer', '.sidebar-primary-actions button:first-child', '点「添加图层」，为西段扩建单独建一层。', 'Choose Add layer for the western expansion.'),
        action('layerName', '.modal-dialog .primary-button', '输入「1988–1995 · 西连南头」并保存。', 'Enter “1988–1995 · West to Nantou” and save.'),
        action('selected', '.layer-section:first-of-type .layer-name', '点回第一层的名称。早期地点、路段和片区都画在这一层。', 'Select the first layer by name. Its places, line and area all belong together.'),
      ],
      tip: text('点图层名称决定往哪一层画。勾选框控制哪些年代可见。', 'The layer name sets where to draw. Checkboxes set which periods are visible.'),
    },
    {
      label: text('标事件', 'Events'), title: text('把四件事放回街上', 'Place four events on the street'),
      actions: [
        action('cai', '.search-place-add', '搜「蔡屋围」，添加地点，把标题改成「1980 · 蔡屋围」，写下首段柏油路通车。', 'Find Caiwuwei, add the place and title it “1980 · Caiwuwei”. Record the first paved stretch.'),
        action('shangbu', '.search-place-add', '用上步路与深南中路交会处定位「1982 · 上步」，标出拓宽工程。', 'Locate “1982 · Shangbu” near Shangbu Road and mark the widening.'),
        action('hotel', '.search-place-add', '添加「1985 · 上海宾馆」，记下开业时间和它在当年城郊分界上的位置。', 'Add “1985 · Shanghai Hotel” and note its opening on the edge of town.'),
        action('rail', '.search-place-add', '在广深铁路跨深南东路处标「1987 · 广深铁路桥」，记录桥下道路通车。', 'Mark “1987 · Rail crossing” where the railway crosses Shennan East Road.'),
        action('pins', '.layer-section:first-of-type .layer-body', '展开第一层，核对四个年份。给宾馆选旅馆图标，给铁路桥选火车图标。', 'Expand the first layer and check the dates. Use hotel and train symbols for the last two events.'),
      ],
      tip: text('旧地名搜不到时，可用「添加标记」在地图上落点，并在说明里写明定位依据。', 'For vanished names, drop a pin and explain the reference used to locate it.'),
    },
    {
      label: text('画路段', 'Road'), title: text('画出 1987 年的十里长街', 'Trace the street as of 1987'),
      actions: [
        action('line', '[data-tool="line"]', '选中第一层，点「绘制线条」。', 'Select the first period and choose Draw line.'),
        action('vertices', '.finish-drawing-button', '从东边的新秀立交起笔，沿深南东路、深南中路向西画到上海宾馆，点「完成」。', 'Draw west from Xinxiu via Shennan East and Middle Roads to Shanghai Hotel. Click Finish.'),
        action('saveLine', '.draft-point-actions .save', '保存为「1987 · 新秀立交至上海宾馆」。说明里写上通车日期和史料记载的 6.8 公里。', 'Save as “1987 · Xinxiu to Shanghai Hotel”. Include the opening date and the recorded length of 6.8 km.'),
        action('arrows', '.reference-style-slider.is-direction', '把线改为砖红色，箭头方向调到 +55，让箭头指向西边。', 'Use brick red and set arrow direction to +55 for westward arrows.'),
      ],
      tip: text('道路沿革按年代读，线条沿道路画。箭头表示修建方向。', 'Read events in time order, but trace the actual street. Arrows indicate expansion.'),
    },
    {
      label: text('添西段', 'Expand'), title: text('切到第二层，把路画到南头', 'Extend the road in the second period'),
      actions: [
        action('second', '.layer-section:last-of-type .layer-name', '选第二层，标出锦绣中华、华侨城、南头古城和地王大厦，分别写上 1989、1992、1993 和 1995。', 'Select the second period. Mark Splendid China, OCT, Nantou and Diwang for 1989, 1992, 1993 and 1995.'),
        action('extend', '.finish-drawing-button', '在第二层重画从新秀到上海宾馆的一段，再经福田、华侨城画到南头。保存全线，改成青绿色。', 'On this layer trace from Xinxiu through Shanghai Hotel and west via Futian and OCT to Nantou. Save in teal.'),
        action('shape', '.shape-tool-menu button:first-child', '仍选第二层，放大华侨城，点「绘制图形」里的「自由绘制」。', 'Stay in the second period. Zoom to OCT and select Free polygon under Draw a shape.'),
        action('outline', '.finish-drawing-button', '沿景区周边落点，至少画三个不共线的点，点「完成」。', 'Place at least three non-collinear vertices around the park district and click Finish.'),
        action('saveArea', '.draft-point-actions .save', '保存为「华侨城景区一带」，注明只示意开园事件发生的片区。', 'Save as “OCT park district” and note that it approximates the opening event’s surroundings.'),
        action('tint', '.reference-style-slider', '把填色调淡。再回第一层，用同样方法标出上步工业区一带。', 'Use a translucent fill. Repeat for the Shangbu industrial area in the first layer.'),
      ],
      tip: text('第二层画完整道路，这样单独打开它也能看见全线。', 'Draw the complete road so that the later layer also works on its own.'),
    },
    {
      label: text('配史料', 'Sources'), title: bridge ? text('给铁路桥配一张 1987 年的照片', 'Annotate the railway crossing')
        : text('给' + sourceEvent.record.place + '配上史料', 'Document ' + sourceEvent.record.place),
      actions: [
        ...(bridge ? [action('pencil', '.place-card-actions .lucide-pencil', '打开第一层的「1987 · 广深铁路桥」，点铅笔编辑详情。', 'Open the 1987 railway crossing in the first layer and choose the pencil.'),
        action('note', 'button.detail-insert-tool', '插入文字，写下铁路抬高后，汽车怎样从桥下通过，再附上通车报道出处。', 'Insert text explaining the underpass and cite the opening report.'),
        action('photo', 'label.detail-insert-tool', '插入有权使用的照片，写明拍摄年份、画面地点、摄影者或收藏机构。', 'Add a photograph you have permission to use. Caption its date, place and photographer or collection.'),
        action('saveNote', '.feature-detail-save', '检查图文后保存。对照图中的列车和公交车，读者能看懂路口怎样变了。', 'Save after checking the caption. The train and buses illustrate how the crossing changed.')] : [
          action('pencil', '.place-card-actions .lucide-pencil', '在对应年代的图层中打开「' + sourceEvent.name + '」，点铅笔。', 'Open “' + sourceEvent.name + '” in its period layer and click the pencil.'),
          action('note', 'button.detail-insert-tool', '插入文字，说明「' + sourceEvent.record.title + '」的经过，附上史料出处。', 'Add a note on “' + sourceEvent.record.title + '” and cite its source.'),
          action('photo', 'label.detail-insert-tool', '插入照片，注明「' + sourceEvent.record.date + ' · ' + sourceEvent.record.caption + '」和图片来源。', 'Insert the image. Include its credit and caption “' + sourceEvent.record.date + ' · ' + sourceEvent.record.caption + '”.'),
          action('saveNote', '.feature-detail-save', '用文字指出画面中的「' + sourceEvent.record.marks.map(m => m.name).join('」和「') + '」，检查图文后保存。', 'Explain the two landmarks in the image and save.'),
        ]),
      ],
      tip: text('资料照和事件可能相差几年。例如上海宾馆的照片拍于 1984 年，开业在 1985 年。', 'Image dates can differ from event dates. Shanghai Hotel was photographed in 1984 and opened in 1985.'),
    },
    {
      label: text('对照分享', 'Share'), title: text('逐层核对，再分享', 'Check both periods before sharing'),
      actions: [
        action('compare', '.layer-section:first-of-type input[type="checkbox"]', '轮流勾选两层。第一期止于上海宾馆，第二期应能一直看到南头。', 'Toggle the layers. The first ends at Shanghai Hotel and the second reaches Nantou.'),
        action('preview', '.sidebar-primary-actions button:last-child', '点「预览」，按年份检查事件、配图和引文。', 'Choose Preview and review the chronology, images and sources.'),
        action('share', '.sidebar-primary-actions button:nth-child(2)', '返回编辑器，确认图片授权与公开范围后点「分享」。', 'Return to the editor, check permissions and audience, then choose Share.'),
        action('link', '.share-link-actions button', '点「创建只读链接」。持有链接的人都能打开地图。', 'Create a read-only link. Anyone with the link can view the map.'),
        action('copy', '.share-link-actions button:last-child', '复制链接，在未登录的窗口中检查图层切换。', 'Copy the link and test switching periods in a signed-out window.'),
      ],
      tip: text('演示不会创建公开链接。分期文件可以在下方分别下载。', 'The demo creates no public link. Download each period separately below.'),
    },
  ];
}

export function sceneMap(map, scene, chapter) {
  const pin = pinScenes.indexOf(scene);
  const standard = scene === 'search' || scene === 'base';
  const firstCount = pin >= 0 ? pin : chapter < 3 ? 0 : chapter > 5 || scene === 'tint' ? 6
    : chapter > 4 || ['saveLine', 'arrows'].includes(scene) ? 5 : 4;
  const lateCount = chapter < 5 || scene === 'second' ? 0 : scene === 'extend' ? 4
    : ['shape', 'outline'].includes(scene) ? 5 : 6;
  return {
    ...map, base_map: standard ? 'standard' : map.base_map,
    base_map_features: standard ? undefined : map.base_map_features,
    layers: map.layers.map((layer, i) => ({
      ...layer, visible: !(scene === 'compare' && !i),
      features: layer.features.slice(0, i ? lateCount : firstCount),
    })),
  };
}
