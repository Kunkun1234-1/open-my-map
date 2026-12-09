import { useMemo, useRef, useState } from 'react';
import { Camera, GitFork, MapPin, Move, PaintBucket, Pencil, Route, Ruler, Shapes, Trash2, X } from 'lucide-react';
import { getFeatureDetailPhotos } from '../../../shared/feature-details.js';
import FeatureMediaGallery from '../FeatureMediaGallery.jsx';
import { geometryCoordinates } from '../map-engine-utils.js';
import { formatRouteDuration } from '../../routing.js';
import { formatArea, formatDistance } from './MeasurePanel.jsx';
import { measurementArea, measurementDistance } from './measurement.js';
import MarkerStylePopover from './MarkerStylePopover.jsx';

export const COLORS = ['#1a73e8', '#00897b', '#8e24aa', '#e85d4a', '#f9ab00', '#d93025', '#5f6368', '#039be5'];

export default function FeatureCard({ feature, layer, canEdit, busy = false, lang, onClose, onCopyCoordinates, onStyle, onStylePreview, onEditDetails, onRemovePhoto, onMedia, onRoute, onAdjust, onDelete }) {
  const [styleOpen, setStyleOpen] = useState(false);
  const styleButtonRef = useRef(null);
  const text = (zh, en) => lang === 'en' ? en : zh;
  const isPoint = feature.type === 'Point';
  const isPolygon = feature.type === 'Polygon';
  const routeData = feature.style?.routeData;
  const coordinates = isPoint ? `${Number(feature.geometry.coordinates[1]).toFixed(5)}, ${Number(feature.geometry.coordinates[0]).toFixed(5)}` : '';
  const rings = isPolygon ? feature.geometry.coordinates : [];
  const distance = routeData && Number.isFinite(routeData.distance) ? routeData.distance
    : isPolygon ? rings.reduce((total, ring) => total + measurementDistance(ring, true), 0)
      : measurementDistance(geometryCoordinates(feature.geometry));
  const area = isPolygon ? Math.max(0, measurementArea(rings[0] || []) - rings.slice(1).reduce((total, ring) => total + measurementArea(ring), 0)) : 0;
  const photos = useMemo(() => getFeatureDetailPhotos(feature), [feature]);
  const currentColor = feature.style.color || layer.style.color || '#1a73e8';

  return (
    <article
      className="my-maps-place-card feature-detail-card"
      aria-label={`${feature.name} ${isPoint ? text('地点详情', 'place details') : text('详情', 'details')}`}
      onClickCapture={(event) => { event.nativeEvent.openMyMapCardInteraction = true; }}
    >
      <header className="place-card-header">
        <div>
          <h2>{feature.name}</h2>
        </div>
        <button type="button" className="place-card-close" onClick={onClose} aria-label={isPoint ? text('关闭地点详情', 'Close place details') : text('关闭要素详情', 'Close feature details')} title={text('关闭', 'Close')}><X size={21} /></button>
      </header>
      <FeatureMediaGallery attachments={photos} featureName={feature.name} compact editable={canEdit}
        deleteDisabled={busy} onDelete={onRemovePhoto}
        removeLabel={(photo) => text(`从详情中移除照片：${photo.original_name}`, `Remove photo from details: ${photo.original_name}`)} />
      <footer className="place-card-footer">
        {isPoint ? <button type="button" className="place-card-coordinates" onClick={onCopyCoordinates} aria-label={text(`复制坐标 ${coordinates}`, `Copy coordinates ${coordinates}`)} title={text('复制坐标', 'Copy coordinates')}>
          <MapPin size={14} /><span>{coordinates}</span>
        </button> : <div className="feature-card-metrics">
          {isPolygon ? <span title={text('面积', 'Area')} aria-label={`${text('面积', 'Area')} ${formatArea(area, lang)}`}><Shapes size={15} />{formatArea(area, lang)}</span> : null}
          <span title={isPolygon ? text('周长', 'Perimeter') : text('长度', 'Length')} aria-label={`${isPolygon ? text('周长', 'Perimeter') : text('长度', 'Length')} ${formatDistance(distance, lang)}`}><Ruler size={15} />{formatDistance(distance, lang)}</span>
          {routeData && Number.isFinite(routeData.duration) ? <span>{formatRouteDuration(routeData.duration, lang)}</span> : null}
        </div>}
        <nav className="place-card-actions" aria-label={isPoint ? text('地点操作', 'Place actions') : text('要素操作', 'Feature actions')}>
          {canEdit ? <>
          {!isPoint && !(routeData && onRoute) ? <button type="button" disabled={busy} onClick={() => { setStyleOpen(false); onAdjust(); }} aria-label={text('调整形状', 'Adjust shape')} title={text('调整形状', 'Adjust shape')}><Move size={18} /></button> : null}
          <button ref={styleButtonRef} type="button" disabled={busy} className={styleOpen ? 'active' : ''} onClick={() => setStyleOpen((open) => !open)} aria-label={isPoint ? text('设置地点样式', 'Set place style') : text('设置要素样式', 'Set feature style')} aria-expanded={styleOpen} aria-haspopup="dialog" title={text('设置样式', 'Set style')}><PaintBucket size={18} /></button>
          <button type="button" disabled={busy} onClick={() => { setStyleOpen(false); onEditDetails(); }} aria-label={text('编辑详情', 'Edit details')} title={text('编辑详情', 'Edit details')}><Pencil size={18} /></button>
          <button type="button" disabled={busy} onClick={onMedia} aria-label={text('上传图片或视频', 'Upload images or videos')} title={text('添加图片或视频', 'Add images or videos')}><Camera size={18} /></button></> : null}
          {isPoint && onRoute ? <button type="button" onClick={onRoute} aria-label={text('以此地点为路线起点', 'Use this place as the route origin')} title={text('添加路线', 'Add directions')}><GitFork size={18} /></button> : null}
          {canEdit ? <button type="button" disabled={busy} className="danger" onClick={onDelete} aria-label={isPoint ? text('删除地点', 'Delete place') : text('删除要素', 'Delete feature')} title={text('删除', 'Delete')}><Trash2 size={18} /></button> : null}
        </nav>

      </footer>
      {styleOpen && canEdit ? <MarkerStylePopover onPreview={onStylePreview} busy={busy} featureType={feature.type} featureStyle={feature.style} layerStyle={layer.style} showIcons={isPoint} anchorRef={styleButtonRef} name={feature.name} color={currentColor} icon={feature.style?.icon || layer.style?.icon} inheritIcon={!feature.style?.icon} lang={lang} onSave={onStyle} onClose={() => setStyleOpen(false)} /> : null}
      {routeData && onRoute ? <div className="feature-card-edit-actions">
        <button type="button" onClick={onRoute}><Route size={15} />{canEdit ? text('编辑路线', 'Edit directions') : text('查看路线', 'View directions')}</button>
      </div> : null}
    </article>
  );
}
