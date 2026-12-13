import { useEffect, useRef, useState } from 'react';
import { Camera, Eye, Hand, Layers, MapPin, Redo2, Route, Ruler, Share2, Shapes, Undo2, Waypoints, X } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';
import { MAX_FILES_PER_UPLOAD, MEDIA_ACCEPT, validateMediaSelection } from '../FeatureMediaGallery.jsx';
import ShapeToolMenu from './ShapeToolMenu.jsx';

export function Modal({ title, children, onClose, size = 'normal', className = '', backdropClassName = '', onKeyDown, style, closeDisabled = false }) {
  const { t } = useI18n();
  return (
    <div className={`modal-backdrop ${backdropClassName}`} role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={`modal-dialog ${size} ${className}`} role="dialog" aria-modal="true" aria-label={title} onKeyDown={onKeyDown} style={style}>
        <header><h2>{title}</h2><button className="icon-button" disabled={closeDisabled} onClick={onClose} aria-label={t('common.close')}><X size={20} /></button></header>
        {children}
      </section>
    </div>
  );
}

export function LayerNameDialog({ layer, onSave, onClose, initialName, autoFocus = true }) {
  const { lang } = useI18n();
  const text = (zh, en) => lang === 'en' ? en : zh;
  const [name, setName] = useState(initialName || layer?.name || text('无标题图层', 'Untitled layer'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pendingRef = useRef(false);
  const inputRef = useRef(null);
  useEffect(() => { if (autoFocus) { inputRef.current?.focus(); inputRef.current?.select(); } }, [autoFocus]);
  const close = () => { if (!pendingRef.current) onClose(); };
  const submit = async (event) => {
    event.preventDefault();
    if (pendingRef.current || !name.trim()) return;
    pendingRef.current = true; setBusy(true); setError('');
    try { await onSave(name.trim()); }
    catch (requestError) { setError(requestError.message); }
    finally { pendingRef.current = false; setBusy(false); }
  };
  return <Modal title={layer ? text('重命名图层', 'Rename layer') : text('添加图层', 'Add layer')} onClose={close} closeDisabled={busy} style={{ width: 'min(360px, 100%)' }} onKeyDown={(event) => {
    event.stopPropagation();
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.preventDefault(); close(); }
  }}>
    <form className="dialog-form" onSubmit={submit}>
      <label>{text('图层名称', 'Layer name')}<input ref={inputRef} value={name} onChange={(event) => setName(event.target.value)} maxLength={180} required disabled={busy} /></label>
      {error ? <p className="feature-media-error" role="alert">{error}</p> : null}
      <footer className="dialog-actions"><span /><div>
        <button type="button" className="text-button" disabled={busy} onClick={close}>{text('取消', 'Cancel')}</button>
        <button type="submit" className="primary-button" disabled={busy || !name.trim()}>{busy ? text('保存中…', 'Saving…') : text('保存', 'Save')}</button>
      </div></footer>
    </form>
  </Modal>;
}

export function ShareDialog({ map, share, onGenerate, onClose }) {
  const { t } = useI18n();
  const link = share ? `${window.location.origin}/view/${share.token}` : '';
  return (
    <Modal title={t('editor.shareMap')} onClose={onClose}>
      <div className="share-dialog-body">
        <div className="share-map-row">
          <span className="share-map-icon"><Layers size={22} aria-hidden="true" /></span>
          <div>
            <b>{map.name}</b>
            <p>{!share && map.visibility === 'private' ? t('editor.limitedMap') : t('editor.linkAnyone')}</p>
          </div>
        </div>
        <div className="share-access-row">
          <b>{t('editor.readOnlyMap')}</b>
          <p>{t('editor.shareReadonly')}</p>
        </div>
        {link ? <input className="share-link-input" readOnly value={link} aria-label={t('editor.shareLink')} /> : null}
        <div className="share-link-actions">
          <button type="button" className="secondary-button" onClick={onGenerate}>
            {share ? t('editor.reuseShareLink') : t('editor.createShareLink')}
          </button>
          {link ? (
            <button type="button" className="secondary-button" onClick={() => navigator.clipboard.writeText(link)}>
              {t('editor.copyLink')}
            </button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

export function DrawingToolbar({ activeTool, onTool, canUndo, canRedo, onUndo, onRedo, canEdit = true, previewShapes = false }) {
  const { t, lang } = useI18n();
  const tools = [
    ['pan', t('editor.toolPan'), Hand],
    ['marker', t('editor.toolMarker'), MapPin],
    ['line', t('editor.toolLine'), Waypoints],
    ['polygon', t('editor.toolPolygon'), Shapes],
    ['route', t('editor.toolRoute'), Route],
    ['measure', t('editor.toolMeasure'), Ruler],
  ];
  return (
    <div className="drawing-toolbar" role="toolbar" aria-label={t('editor.toolPan')}>
      <button className="tool-button" disabled={!canUndo} onClick={onUndo} aria-label={t('editor.undo')}><Undo2 size={17} /></button>
      <button className="tool-button" disabled={!canRedo} onClick={onRedo} aria-label={t('editor.redo')}><Redo2 size={17} /></button>
      <span className="tool-divider" />
      {tools.map(([key, label, Icon]) => {
        if (key === 'polygon') return <ShapeToolMenu key={key} previewOpen={previewShapes} activeTool={activeTool} onTool={onTool} disabled={!canEdit} lang={lang} />;
        const writeTool = !['pan', 'measure', 'route'].includes(key);
        return (
          <button
            key={key}
            data-tool={key}
            className={activeTool === key ? 'tool-button active' : 'tool-button'}
            onClick={() => onTool(key)}
            title={label}
            aria-label={label}
            disabled={writeTool && !canEdit}
          >
            <Icon size={17} />
          </button>
        );
      })}
    </div>
  );
}

export function DraftFeatureCard({ feature, onSave, onCancel, autoFocus = true }) {
  const { lang } = useI18n();
  const text = (zh, en) => lang === 'en' ? en : zh;
  const isPoint = feature.geometry.type === 'Point';
  const [name, setName] = useState(feature.name || (isPoint ? text('新地点', 'New place') : text('新要素', 'New feature')));
  const [description, setDescription] = useState(feature.description || '');
  const [pendingFiles, setPendingFiles] = useState([]);
  const [mediaError, setMediaError] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const mediaInputRef = useRef(null);
  const nameInputRef = useRef(null);
  useEffect(() => {
    if (!autoFocus) return;
    const frame = requestAnimationFrame(() => nameInputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [autoFocus]);

  const handleMediaSelection = (event) => {
    const selectedFiles = Array.from(event.target.files || []);
    event.target.value = '';
    if (!selectedFiles.length) return;
    try {
      setMediaError('');
      const files = validateMediaSelection(selectedFiles, pendingFiles.length, lang);
      if (pendingFiles.length + files.length > MAX_FILES_PER_UPLOAD) {
        throw new Error(text(`保存前最多选择 ${MAX_FILES_PER_UPLOAD} 个文件`, `Choose up to ${MAX_FILES_PER_UPLOAD} files before saving`));
      }
      setPendingFiles((current) => [...current, ...files]);
    } catch (selectionError) {
      setMediaError(selectionError.message);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saveBusy) return;
    setSaveBusy(true);
    const saved = await onSave({
      ...feature,
      name: name.trim() || (isPoint ? text('无标题地点', 'Untitled place') : text('无标题要素', 'Untitled feature')),
      description,
      pendingFiles,
    });
    if (!saved) setSaveBusy(false);
  };

  return (
    <article
      className="my-maps-place-card draft-point-card"
      aria-label={isPoint ? text('添加地点', 'Add place') : text('添加要素', 'Add feature')}
      onClickCapture={(event) => { event.nativeEvent.openMyMapCardInteraction = true; }}
      onKeyDown={(event) => { if (event.key === 'Escape' && !event.nativeEvent.isComposing && !saveBusy) { event.preventDefault(); event.stopPropagation(); onCancel(); } }}
    >
      <form className="place-card-edit-form" onSubmit={submit}>
        <div className="place-card-edit-fields">
          <input ref={nameInputRef} disabled={saveBusy} value={name} onFocus={(event) => event.currentTarget.select()} onChange={(event) => setName(event.target.value)} aria-label={isPoint ? text('地点名称', 'Place name') : text('要素名称', 'Feature name')} />
          <textarea rows="2" disabled={saveBusy} value={description} onChange={(event) => setDescription(event.target.value)} aria-label={isPoint ? text('地点说明', 'Place description') : text('要素说明', 'Feature description')} placeholder={text('添加说明', 'Add a description')} />
          {mediaError ? <p role="alert">{mediaError}</p> : null}
        </div>
        <button type="button" className="place-card-close" disabled={saveBusy} onClick={onCancel} aria-label={isPoint ? text('取消添加地点', 'Cancel adding place') : text('取消添加要素', 'Cancel adding feature')} title={text('取消', 'Cancel')}><X size={21} /></button>
        {pendingFiles.length ? (
          <div className="draft-point-pending" aria-label={text('待上传资料', 'Pending uploads')}>
            {pendingFiles.map((file) => (
              <span key={`${file.name}-${file.size}-${file.lastModified}`}>
                <span title={file.name}>{file.name}</span>
                <button type="button" disabled={saveBusy} onClick={() => setPendingFiles((files) => files.filter((item) => item !== file))} aria-label={text(`移除待上传文件 ${file.name}`, `Remove pending file ${file.name}`)}><X size={13} /></button>
              </span>
            ))}
          </div>
        ) : null}
        <footer className="draft-point-actions">
          <button type="button" className="draft-point-media-button" onClick={() => mediaInputRef.current?.click()} disabled={saveBusy || pendingFiles.length >= MAX_FILES_PER_UPLOAD}>
            <Camera size={17} /><span>{pendingFiles.length ? text(`${pendingFiles.length} 个资料`, `${pendingFiles.length} files`) : text('添加图片或视频', 'Add image or video')}</span>
          </button>
          <div>
            <button type="button" disabled={saveBusy} onClick={onCancel}>{text('取消', 'Cancel')}</button>
            <button type="submit" className="save" disabled={saveBusy}>{saveBusy ? text('保存中…', 'Saving…') : text('保存', 'Save')}</button>
          </div>
        </footer>
        <input ref={mediaInputRef} type="file" className="visually-hidden" accept={MEDIA_ACCEPT} multiple onChange={handleMediaSelection} aria-label={text('选择图片或视频', 'Choose images or videos')} />
      </form>
    </article>
  );
}


export function MapActions({ onAddLayer, onShare, onPreview, disableAdd }) {
  const { t } = useI18n();
  return (
    <div className="sidebar-primary-actions">
      <button onClick={onAddLayer} disabled={disableAdd}><Layers size={16} /> {t('editor.addLayer')}</button>
      <button onClick={onShare}><Share2 size={16} /> {t('editor.share')}</button>
      <button onClick={onPreview}><Eye size={16} /> {t('editor.preview')}</button>
    </div>
  );
}
