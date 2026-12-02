import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Clock, Copy, ExternalLink, LoaderCircle, MapPin, Phone, Plus, Route, X } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import './search-my-maps.css';

export function safePlaceUrl(url) {
  try {
    const parsed = new URL(url);
    return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : null;
  } catch { return null; }
}

export function compactPlaceCategory(place) {
  return (place.category || place.type || '').split(';').filter(Boolean).slice(-1)[0] || '';
}

export function SearchPlacePopup({ place, error, canAdd, layerName, onAdd, onDirections }) {
  const { t } = useI18n();
  const details = place.address || compactPlaceCategory(place);
  return (
    <article className="my-maps-place-card search-place-card search-place-popup"
      aria-label={place.name || t('editor.selectedPlace')}
      onClickCapture={event => { event.nativeEvent.openMyMapCardInteraction = true; }}>
      <h2>{place.name || t('editor.selectedPlace')}</h2>
      {details && <p className="search-place-summary">{details}</p>}
      {error && <p className="search-place-error" role="alert">{error}</p>}
      <div className="search-place-actions">
        <button type="button" className="search-place-add"
          title={canAdd && layerName ? t('editor.addPlaceToLayer', { name: layerName }) : undefined}
          onClick={() => canAdd ? onAdd(place) : onDirections(place)}>
          {canAdd ? <Plus size={15} aria-hidden="true" /> : <Route size={15} aria-hidden="true" />}
          {t(canAdd ? 'editor.addPlaceToMap' : 'editor.routeToPlace')}
        </button>
      </div>
    </article>
  );
}

function PlaceCoordinates({ position }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const resetRef = useRef(null);
  useEffect(() => () => window.clearTimeout(resetRef.current), []);
  if (!position) return null;
  const coordinate = `${Number(position[1]).toFixed(6)}, ${Number(position[0]).toFixed(6)}`;
  const copy = async () => {
    setError('');
    try {
      await navigator.clipboard.writeText(coordinate);
      setCopied(true);
      window.clearTimeout(resetRef.current);
      resetRef.current = window.setTimeout(() => setCopied(false), 2000);
    } catch { setError('placeSearch.copyFailed'); }
  };
  return (
    <div className="search-place-coordinates">
      <div><span className="place-coordinate-text">{coordinate}</span><small>{t('placeSearch.coordinateOrder')}</small></div>
      <button type="button" onClick={copy} aria-label={t('placeSearch.copyCoordinates')} title={copied ? t('placeSearch.copied') : t('placeSearch.copyCoordinates')}><Copy size={15} /><span>{copied ? t('placeSearch.copied') : t('placeSearch.copy')}</span></button>
      {error ? <p role="alert">{t(error)}</p> : null}
    </div>
  );
}

export default function SearchPlaceCard({ search, searchPanelState, onAdd, onDirections, onClose, canAdd = true, layerName = '', compact = true }) {
  const { t } = useI18n();
  const state = search || searchPanelState;
  const place = state?.selectedPlace;
  if (!place) return null;
  const category = compactPlaceCategory(place);
  const website = safePlaceUrl(place.website);
  const photos = (place.photos || []).filter((photo) => safePlaceUrl(photo.url));
  const addAvailable = Boolean(canAdd && onAdd);
  return (
    <article className={`my-maps-place-card search-place-card${compact ? ' compact' : ''}`} aria-label={t('placeSearch.card')} onClickCapture={(event) => { event.nativeEvent.openMyMapCardInteraction = true; }}>
      <header className="search-place-header">
        {state.results?.length && state.backToResults ? <button type="button" className="search-place-back" onClick={state.backToResults} aria-label={t('common.back')} title={t('common.back')}><ArrowLeft size={17} /></button> : null}
        <div><h2>{place.name || t('editor.selectedPlace')}</h2>{category ? <p>{category}</p> : null}</div>
        <button type="button" className="search-place-close" onClick={onClose || state.clear} aria-label={t('placeSearch.closeCard')}><X size={19} /></button>
      </header>
      {place.address ? <p className="search-place-address"><MapPin size={15} /><span>{place.address}</span></p> : null}
      {state.detailLoading ? <p className="search-place-loading" role="status"><LoaderCircle size={15} className="spin" />{t('placeSearch.loadingDetails')}</p> : null}
      {state.error ? <p className="search-place-error" role="alert">{state.error}</p> : null}
      {addAvailable ? <p className="search-place-target">{t('placeSearch.currentLayer')}<b title={layerName || undefined}>{layerName || t('placeSearch.selectedLayer')}</b></p> : null}
      <div className="search-place-actions">
        {addAvailable ? <button type="button" className="search-place-add" onClick={() => onAdd(place)} disabled={!place.position} title={t('editor.addPlaceToLayer', { name: layerName || t('placeSearch.selectedLayer') })}><Plus size={16} /><span>{t('editor.addPlaceToMap')}</span></button> : null}
        {onDirections ? <button type="button" className="search-place-directions" onClick={() => onDirections(place)} disabled={!place.position}><Route size={16} /><span>{t('editor.routeToPlace')}</span></button> : null}
      </div>
      <details className="search-place-more" key={place.id}>
        <summary>{t('placeSearch.placeInfo')}</summary>
        <div className="search-place-information">
          {photos.length ? <div className="search-place-photos" aria-label={t('placeSearch.photos')}>{photos.map((photo, index) => <a key={`${photo.url}-${index}`} href={safePlaceUrl(photo.url)} target="_blank" rel="noreferrer"><img src={safePlaceUrl(photo.url)} alt={photo.title || t('placeSearch.photo', { name: place.name, n: index + 1 })} loading="lazy" /></a>)}</div> : null}
          {place.businessHours ? <div className="search-place-info-row"><Clock size={15} /><span>{place.businessHours}</span></div> : null}
          {place.phone ? <div className="search-place-info-row"><Phone size={15} /><a href={`tel:${place.phone.replace(/[^\d+,;]/g, '')}`}>{place.phone}</a></div> : null}
          {website ? <div className="search-place-info-row"><ExternalLink size={15} /><a href={website} target="_blank" rel="noreferrer">{new URL(website).hostname}</a></div> : null}
          <PlaceCoordinates key={place.id} position={place.position} />
          <p className="search-place-source">{t('placeSearch.attribution')}</p>
        </div>
      </details>
    </article>
  );
}
