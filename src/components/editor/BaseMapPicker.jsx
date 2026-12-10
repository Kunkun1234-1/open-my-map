import { useId, useRef } from 'react';
import { BASE_MAP_FEATURES, BASE_MAPS, normalizeBaseMapFeatures, normalizeBaseMapKey } from '../../../shared/base-map.js';
import { baseMapPreviewStyle } from '../../utils.js';
import './base-map-picker.css';

const TONES = {
  standard: ['灰绿', 'Grey green'], satellite: ['深林绿', 'Forest green'], terrain: ['雾白', 'Mist white'],
  dark: ['炭黑', 'Charcoal'], fresh: ['草绿', 'Grass green'], grey: ['蓝灰', 'Slate grey'],
  graffiti: ['淡紫', 'Lavender'], blue: ['深蓝', 'Deep blue'], wine: ['赭褐', 'Ochre brown'],
};

const FEATURE_LABELS = {
  bg: ['区域底色', 'Area fills'],
  road: ['道路与路名', 'Roads and road names'],
  building: ['建筑物', 'Buildings'],
  point: ['高德兴趣点', 'AMap places'],
};

function MapDisplayOptions({ id, baseMap, features, lang, onChange }) {
  const text = (zh, en) => lang === 'en' ? en : zh;
  const satellite = baseMap === 'satellite';
  let detailsHint = text('放大地图可查看建筑轮廓。', 'Zoom in to see building outlines.');
  if (satellite) {
    detailsHint = text('卫星影像可叠加高德路网与标注。', 'Satellite imagery can show AMap roads and labels.');
  } else if (baseMap === 'graffiti' || baseMap === 'wine') {
    detailsHint = text('此样式可能隐藏高德兴趣点。', 'This style may hide AMap places.');
  }
  const name = (option) => text(option.name, option.englishName);

  return <div id={id} className="map-basemap-options">
    <div className="map-basemap-option-groups">
      <fieldset>
        <legend>{text('底图样式', 'Basemap style')}</legend>
        <div className="map-basemap-modes">
          {Object.entries(BASE_MAPS).map(([key, option]) => <label key={key} className="map-basemap-mode">
            <input
              type="radio"
              name={`${id}-style`}
              value={key}
              checked={key === baseMap}
              aria-label={name(option)}
              onChange={() => onChange({ base_map: key })}
            />
            <span className="map-basemap-mode-tile">
              <span className="map-basemap-mode-preview" style={baseMapPreviewStyle(key)} aria-hidden="true" />
              <span className="map-basemap-mode-name">{name(option)}</span>
            </span>
          </label>)}
        </div>
      </fieldset>
      <fieldset className="map-basemap-features" aria-describedby={`${id}-details-hint`}>
        <legend>{text('地图显示内容', 'Map details')}</legend>
        <p className="map-basemap-tone"><i style={{ backgroundColor: baseMapPreviewStyle(baseMap).backgroundColor }} />{text('预览主色', 'Preview colour')} · {text(...TONES[baseMap])} <code>{baseMapPreviewStyle(baseMap).backgroundColor.toUpperCase()}</code></p>
        <p id={`${id}-details-hint`}>{detailsHint}</p>
        <div className="map-basemap-feature-list">
          {(satellite ? ['road'] : BASE_MAP_FEATURES).map((feature) => <label key={feature}>
            <input type="checkbox" checked={features.includes(feature)} onChange={(event) => {
              const checked = event.target.checked;
              onChange({
                base_map_features: normalizeBaseMapFeatures(
                  checked ? [...features, feature] : features.filter((item) => item !== feature),
                ),
              });
            }} />
            {satellite ? text('路网与标注', 'Road network and labels') : text(...FEATURE_LABELS[feature])}
          </label>)}
        </div>
      </fieldset>
    </div>
  </div>;
}

export default function BaseMapPicker({ value, features, open, onToggle, onChange, lang }) {
  const text = (zh, en) => lang === 'en' ? en : zh;
  const toggleRef = useRef(null);
  const optionsId = useId();
  const activeKey = normalizeBaseMapKey(value);
  const { name, englishName } = BASE_MAPS[activeKey];
  return (
    <section className="map-basemap-control" data-base-picker-root aria-label={text('底图', 'Base map')} onKeyDown={(event) => {
      if (event.key === 'Escape' && open) {
        event.stopPropagation();
        onToggle();
        toggleRef.current?.focus({ preventScroll: true });
      }
    }}>
      <button ref={toggleRef} className="map-basemap-current" type="button" onClick={onToggle} aria-expanded={open} aria-controls={open ? optionsId : undefined} aria-label={text(`切换底图，当前：${name}`, `Change base map, current: ${englishName}`)} title={text('底图与显示内容', 'Basemap and map details')}>
        <span className="map-basemap-current-preview" style={baseMapPreviewStyle(activeKey)} aria-hidden="true" />
      </button>
      {open ? <MapDisplayOptions id={optionsId} baseMap={activeKey} features={normalizeBaseMapFeatures(features) ?? BASE_MAP_FEATURES} lang={lang} onChange={onChange} /> : null}
    </section>
  );
}
