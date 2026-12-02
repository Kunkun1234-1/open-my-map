import { useLayoutEffect, useRef } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Layers, LoaderCircle, MapPin, Plus, Route, Search, X } from 'lucide-react';
import SearchPlaceCard, { compactPlaceCategory, safePlaceUrl } from './SearchPlaceCard.jsx';
import { useI18n } from '../../i18n/index.jsx';
import './search-my-maps.css';

export default function SearchResultsPanel({ search, onDirections, onAdd, onClose, canAdd = true, layerName = '', compact = false, onReturnToLayers }) {
  const { t } = useI18n();
  const listRef = useRef(null);
  const scrollRef = useRef(0);
  const previousPageRef = useRef(search.page);
  const place = search.selectedPlace;
  const detail = search.mode === 'detail' && place;
  const addAvailable = Boolean(canAdd && onAdd);

  const targetLayer = layerName || t('placeSearch.selectedLayer');

  useLayoutEffect(() => {
    if (search.mode === 'results' && listRef.current) {
      listRef.current.scrollTop = previousPageRef.current !== search.page ? 0 : scrollRef.current;
    }
    previousPageRef.current = search.page;
  }, [search.mode, search.page]);

  return (
    <section className={`place-search-panel my-maps-search-panel${compact ? ' compact' : ''}`} aria-label={detail ? t('placeSearch.detail') : t('placeSearch.region')}>
      <header className="place-panel-header">
        {detail ? <button type="button" className="icon-button" onClick={search.backToResults} aria-label={t('common.back')}><ArrowLeft size={18} /></button> : <Search size={17} />}
        <div><h2>{detail ? t('placeSearch.detail') : t('placeSearch.results')}</h2>{!detail && !search.loading && search.total > 0 ? <span>{t('placeSearch.count', { n: search.total })}</span> : null}</div>
        {onReturnToLayers ? <button type="button" className="search-return-layers" onClick={onReturnToLayers} aria-label={t('common.back')} title={t('common.back')}><Layers size={16} /><span>{t('common.back')}</span></button> : null}
        <button type="button" className="icon-button" onClick={onClose || search.clear} aria-label={t('placeSearch.closeSearch')}><X size={18} /></button>
      </header>
      {!detail && addAvailable ? <div className="search-results-layer-target">{t('placeSearch.activeLayer')}<b title={layerName || undefined}>{targetLayer}</b></div> : null}
      {!detail && search.searchHereNeeded ? <button type="button" className="search-area-button" onClick={() => search.searchThisArea()} disabled={search.loading}><Search size={16} /> {t('placeSearch.thisArea')}</button> : null}
      {!detail && search.error ? <p className="place-search-error" role="alert">{search.error}</p> : null}
      {detail ? (
        <div className="search-panel-selected-place"><SearchPlaceCard search={search} onAdd={onAdd} onDirections={onDirections} onClose={onClose || search.clear} canAdd={canAdd} layerName={layerName} compact /></div>
      ) : (
        <>
          {search.loading ? <div className="place-search-loading" role="status"><LoaderCircle className="spin" size={18} /><span>{t('placeSearch.loading')}</span></div> : null}
          <div className="place-result-list" ref={listRef} onScroll={(event) => { scrollRef.current = event.currentTarget.scrollTop; }} aria-busy={search.loading}>
            {!search.loading && !search.results.length && !search.error ? <div className="place-search-empty"><MapPin size={24} /><p>{t('placeSearch.empty')}</p><span>{t('placeSearch.tryAgain')}</span></div> : null}
            {search.results.map((result) => (
              <article className="search-result-row" key={result.id}>
                <button type="button" className="place-result-card" onClick={() => search.openDetail(result)} disabled={search.loading} aria-label={t('placeSearch.viewPlace', { name: result.name })}>
                  <span className="place-result-number">{result.index}</span>
                  <div className="place-result-summary"><h3>{result.name}</h3>{compactPlaceCategory(result) ? <p className="place-result-meta">{compactPlaceCategory(result)}</p> : null}<p className="place-result-address">{result.address || t('placeSearch.detailsLink')}</p></div>
                  {safePlaceUrl(result.photos?.[0]?.url) ? <img className="place-result-thumbnail" src={safePlaceUrl(result.photos[0].url)} alt="" loading="lazy" /> : null}
                </button>
                <div className="search-result-actions">
                  {addAvailable ? <button type="button" className="search-result-add" onClick={() => onAdd(result)} disabled={search.loading || !result.position} title={t('editor.addPlaceToLayer', { name: targetLayer })} aria-label={t('placeSearch.addNamed', { name: result.name, layer: targetLayer })}><Plus size={14} /><span>{t('editor.addPlaceToMap')}</span></button> : null}
                  {onDirections ? <button type="button" className="search-result-route" onClick={() => onDirections(result)} disabled={search.loading || !result.position} aria-label={t('placeSearch.routeNamed', { name: result.name })}><Route size={14} /><span>{t('editor.routeToPlace')}</span></button> : null}
                </div>
              </article>
            ))}
          </div>
          {search.total > search.pageSize ? <footer className="place-search-pagination"><button type="button" onClick={search.previousPage} disabled={search.loading || search.page <= 1} aria-label={t('placeSearch.prevPage')}><ChevronLeft size={17} /></button><span>{t('placeSearch.page', { page: search.page, total: search.maxPage || Math.max(1, Math.ceil(search.total / search.pageSize)) })}</span><button type="button" onClick={search.nextPage} disabled={search.loading || search.page >= (search.maxPage || 100) || search.page * search.pageSize >= search.total} aria-label={t('placeSearch.nextPage')}><ChevronRight size={17} /></button></footer> : null}
        </>
      )}
    </section>
  );
}
