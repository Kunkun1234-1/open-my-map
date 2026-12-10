import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { featureDetailCanvasCardStyle, featureDetailImageStyle, featureDetailTextStyle, getFeatureDetailBlocks, getFeatureDetailCanvasCards, hasFeatureDetailCanvas } from '../../shared/feature-details.js';
import FeatureMediaGallery from './FeatureMediaGallery.jsx';
import './feature-detail-content.css';

function attachmentMap(feature) {
  return new Map((feature.attachments || []).map((attachment) => [Number(attachment.id), attachment]));
}

function detailImages(blocks, attachments) {
  return blocks.flatMap((block) => block.type === 'images'
    ? block.images.map((image, index) => ({ ...image, key: `${block.id}:${index}`, attachment: attachments.get(Number(image.attachmentId)) }))
      .filter((image) => image.attachment?.kind === 'image')
    : []);
}

function formattedText(block) {
  if (!Array.isArray(block.runs) || block.runs.map((run) => run?.text || '').join('') !== block.text) {
    return block.text;
  }
  return block.runs.map((run, index) => {
    let content = run.text;
    if (run.underline) content = <u>{content}</u>;
    if (run.italic) content = <em>{content}</em>;
    if (run.bold) content = <strong>{content}</strong>;
    return <span key={`${block.id}:run:${index}`}>{content}</span>;
  });
}

function imageWidth(value) {
  const width = Number(value);
  return Number.isInteger(width) && width >= 25 && width <= 100 ? width : 100;
}

// Fit the visible composition into the preview body without changing the saved layout.
function FittedPreviewCanvas({ children }) {
  const frameRef = useRef(null);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    const canvas = frame.firstElementChild;
    const body = frame.closest('.story-preview-body');
    const content = frame.parentElement;
    const items = Array.from(canvas.querySelectorAll('.feature-detail-canvas-card > :is(p, figure, hr)'));
    const measure = () => {
      const origin = canvas.getBoundingClientRect();
      if (!origin.width || !body.clientHeight) return;
      const previousScale = Number(frame.style.getPropertyValue('--preview-scale')) || 1;
      const bounds = items.map((item) => {
        if (item.tagName !== 'P' || item.style.backgroundColor) return item.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(item);
        return range.getBoundingClientRect();
      }).filter((rect) => rect.width && rect.height);
      const left = bounds.length ? Math.floor(Math.min(...bounds.map((rect) => (rect.left - origin.left) / previousScale))) : 0;
      const top = bounds.length ? Math.floor(Math.min(...bounds.map((rect) => (rect.top - origin.top) / previousScale))) : 0;
      const right = bounds.length ? Math.ceil(Math.max(...bounds.map((rect) => (rect.right - origin.left) / previousScale))) : 0;
      const bottom = bounds.length ? Math.ceil(Math.max(...bounds.map((rect) => (rect.bottom - origin.top) / previousScale))) : 0;
      const width = right - left;
      const height = bottom - top;
      const padding = getComputedStyle(content);
      const availableWidth = content.clientWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight);
      const availableHeight = body.clientHeight - parseFloat(padding.paddingTop) - parseFloat(padding.paddingBottom);
      // Long text keeps its reading size and scrolls inside the card.
      const heightScale = availableHeight / (height || 1);
      const scale = Math.min(1.5, availableWidth / (width || 1),
        items.some((item) => item.tagName === 'P') ? Math.max(1, heightScale) : Math.max(0.01, heightScale));
      frame.style.setProperty('--preview-scale', String(scale));
      frame.style.setProperty('--preview-left', `${-left}px`);
      frame.style.setProperty('--preview-top', `${-top}px`);
      frame.style.setProperty('--preview-width', `${width * scale}px`);
      frame.style.setProperty('--preview-height', `${height * scale}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    observer.observe(body);
    items.forEach((item) => observer.observe(item));
    document.fonts?.addEventListener('loadingdone', measure);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener('loadingdone', measure);
    };
  }, [children]);

  return <div ref={frameRef} className="feature-detail-preview-frame">{children}</div>;
}

export default function FeatureDetailContent({ feature, lang = 'zh', compact = false, fitCanvas = false }) {
  const text = (zh, en) => lang === 'en' ? en : zh;
  const blocks = useMemo(() => getFeatureDetailBlocks(feature), [feature]);
  const canvasCards = useMemo(() => hasFeatureDetailCanvas(blocks) ? getFeatureDetailCanvasCards(blocks) : null, [blocks]);
  const attachments = useMemo(() => attachmentMap(feature), [feature]);
  const images = useMemo(() => detailImages(blocks, attachments), [attachments, blocks]);
  const otherMedia = useMemo(() => (feature.attachments || []).filter((item) => item.kind !== 'image'), [feature.attachments]);
  const imagesRef = useRef(images);
  imagesRef.current = images;
  const triggerRef = useRef(null);
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const [activeImageKey, setActiveImageKey] = useState(null);
  const [failedImageIds, setFailedImageIds] = useState(() => new Set());
  const activeImage = images.find((image) => image.key === activeImageKey) || null;

  useEffect(() => {
    setFailedImageIds(new Set());
    setActiveImageKey(null);
  }, [feature.id, feature.detail_blocks, feature.attachments]);

  const moveLightbox = (offset) => {
    setActiveImageKey((currentKey) => {
      const available = imagesRef.current.filter((image) => !failedImageIds.has(Number(image.attachmentId)));
      if (available.length < 2) return currentKey;
      const currentIndex = available.findIndex((image) => image.key === currentKey);
      return available[((currentIndex < 0 ? 0 : currentIndex) + offset + available.length) % available.length].key;
    });
  };

  const lightboxOpen = Boolean(activeImage && !failedImageIds.has(Number(activeImage.attachmentId)));
  useEffect(() => {
    if (!lightboxOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusFrame = requestAnimationFrame(() => closeRef.current?.focus());
    const onKeyDown = (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        setActiveImageKey(null);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        moveLightbox(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        moveLightbox(1);
      } else if (event.key === 'Tab') {
        const focusable = Array.from(dialogRef.current?.querySelectorAll('button:not(:disabled)') || []);
        const first = focusable[0];
        const last = focusable.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      cancelAnimationFrame(focusFrame);
      window.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      if (triggerRef.current?.isConnected) triggerRef.current.focus({ preventScroll: true });
    };
  }, [failedImageIds, lightboxOpen]);

  const renderPhoto = (image, canvas = false) => {
    const attachment = image.attachment;
    const caption = String(image.caption || '').trim();
    const alt = caption || `${feature.name} · ${attachment.original_name}`;
    const photo = <button type="button" className={canvas ? 'feature-detail-canvas-photo' : undefined} aria-label={text(`查看图片：${alt}`, `View image: ${alt}`)} onClick={(event) => {
      triggerRef.current = event.currentTarget;
      setActiveImageKey(image.key);
    }}>
      <img src={attachment.url} alt={alt} style={featureDetailImageStyle(image)} loading={canvas && fitCanvas ? 'eager' : 'lazy'} decoding="async" onError={() => setFailedImageIds((current) => new Set(current).add(Number(attachment.id)))} />
    </button>;
    return <figure key={image.key}>
      {canvas ? <>
        {photo}
        {caption ? <figcaption className="feature-detail-canvas-caption">{caption}</figcaption> : null}
      </> : <div className="feature-detail-image-body" style={{ width: `${imageWidth(image.width)}%` }}>
        {photo}
        {caption ? <figcaption>{caption}</figcaption> : null}
      </div>}
    </figure>;
  };

  const canvas = canvasCards && <div className="feature-detail-canvas" aria-label={text('详情图文', 'Story layout')}>
    {canvasCards.map((card, index) => {
      const { block, content, key, position } = card;
      const attachment = attachments.get(Number(content.attachmentId));
      const child = block.type === 'divider' ? <hr className="feature-detail-divider" style={{ borderTopStyle: block.line }} /> : block.type === 'text' ? (block.text ? <p className="feature-detail-text" style={featureDetailTextStyle(block)}>{formattedText(block)}</p> : null)
        : attachment?.kind === 'image' && !failedImageIds.has(Number(attachment.id)) ? renderPhoto({ ...content, key, attachment }, true) : null;
      return child ? <div className={`feature-detail-canvas-card is-${block.type}`} data-canvas-card={key}
        key={key} style={{ ...featureDetailCanvasCardStyle(position), '--reveal-index': index }}>{child}</div> : null;
    })}
  </div>;

  return <>
    {blocks.length ? <div className={`feature-detail-content${compact ? ' compact' : ''}`}>
      {canvas ? (fitCanvas ? <FittedPreviewCanvas>{canvas}</FittedPreviewCanvas> : canvas) : blocks.map((block, index) => {
        if (block.type === 'divider') return <hr key={block.id} className="feature-detail-divider" style={{ borderTopStyle: block.line, '--reveal-index': index }} />;
        if (block.type === 'text') {
          return block.text ? <p className="feature-detail-text" key={block.id} style={{ ...featureDetailTextStyle(block), '--reveal-index': index }}>{formattedText(block)}</p> : null;
        }
        const blockImages = block.images.map((image, index) => ({
          ...image,
          key: `${block.id}:${index}`,
          attachment: attachments.get(Number(image.attachmentId)),
        })).filter((image) => image.attachment?.kind === 'image' && !failedImageIds.has(Number(image.attachmentId)));
        if (!blockImages.length) return null;
        return <div className={`feature-detail-images count-${blockImages.length}`} style={{ '--reveal-index': index }} key={block.id}>
          {blockImages.map((image) => renderPhoto(image))}
        </div>;
      })}
      {lightboxOpen && typeof document !== 'undefined' ? createPortal(
        <div className="feature-detail-lightbox" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveImageKey(null); }}>
          <section ref={dialogRef} role="dialog" aria-modal="true" aria-label={text(`${feature.name} 图片查看`, `${feature.name} image viewer`)}>
            <header>
              <strong>{activeImage.caption || activeImage.attachment.original_name}</strong>
              <span>{images.findIndex((image) => image.key === activeImageKey) + 1} / {images.length}</span>
              <button ref={closeRef} type="button" onClick={() => setActiveImageKey(null)} aria-label={text('关闭图片', 'Close image')}><X size={22} /></button>
            </header>
            <div className="feature-detail-lightbox-stage">
              {images.length > 1 ? <button type="button" className="previous" onClick={() => moveLightbox(-1)} aria-label={text('上一张图片', 'Previous image')}><ChevronLeft size={28} /></button> : null}
              <img src={activeImage.attachment.url} alt={activeImage.caption || `${feature.name} · ${activeImage.attachment.original_name}`} />
              {images.length > 1 ? <button type="button" className="next" onClick={() => moveLightbox(1)} aria-label={text('下一张图片', 'Next image')}><ChevronRight size={28} /></button> : null}
            </div>
          </section>
        </div>, document.body,
      ) : null}
    </div> : null}
    {otherMedia.length ? <FeatureMediaGallery attachments={otherMedia} featureName={feature.name} compact={compact} /> : null}
  </>;
}
