import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Trash2, X } from 'lucide-react';
import { featureDetailImageStyle } from '../../shared/feature-details.js';
import { useI18n } from '../i18n/index.jsx';
import './feature-media-gallery.css';

export const MAX_ATTACHMENTS_PER_FEATURE = 12;
export const MAX_FILES_PER_UPLOAD = 8;
export const MEDIA_ACCEPT = '.jpg,.jpeg,.png,.webp,.gif,.avif,.mp4,.webm,.mov,.m4v,image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime,video/x-m4v';

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'm4v']);
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

export function formatFileSize(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function validateMediaSelection(fileList, existingCount = 0, lang = 'zh') {
  const files = Array.from(fileList || []);
  if (!files.length) return [];
  if (files.length > MAX_FILES_PER_UPLOAD) throw new Error(lang === 'en' ? `Upload up to ${MAX_FILES_PER_UPLOAD} files at a time.` : `每次最多上传 ${MAX_FILES_PER_UPLOAD} 个文件`);
  if (existingCount + files.length > MAX_ATTACHMENTS_PER_FEATURE) throw new Error(lang === 'en' ? `Each place can have up to ${MAX_ATTACHMENTS_PER_FEATURE} attachments.` : `每个地点最多保存 ${MAX_ATTACHMENTS_PER_FEATURE} 个附件`);

  for (const file of files) {
    const extension = file.name.split('.').pop()?.toLowerCase() || '';
    const isImage = file.type.startsWith('image/') || IMAGE_EXTENSIONS.has(extension);
    const isVideo = file.type.startsWith('video/') || VIDEO_EXTENSIONS.has(extension);
    if (!isImage && !isVideo) throw new Error(lang === 'en' ? `“${file.name}” is not a supported image or video file.` : `“${file.name}”不是支持的图片或视频`);
    const limit = isImage ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
    if (file.size > limit) throw new Error(lang === 'en' ? `“${file.name}” exceeds the ${isImage ? '15 MB image' : '100 MB video'} limit.` : `“${file.name}”超过${isImage ? '图片 15 MB' : '视频 100 MB'}限制`);
  }
  return files;
}

function imageKey(attachment) {
  return attachment.placementKey ?? attachment.id;
}

export default function FeatureMediaGallery({
  attachments = [],
  featureName,
  compact = false,
  editable = false,
  deleteDisabled = false,
  deletingId = null,
  onDelete,
  removeLabel,
}) {
  const { t } = useI18n();
  const name = featureName || t('editor.selectedPlace');
  const [activeImageId, setActiveImageId] = useState(null);
  const triggerRef = useRef(null);
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const images = useMemo(() => attachments.filter((attachment) => attachment.kind === 'image'), [attachments]);
  const imagesRef = useRef(images);
  imagesRef.current = images;
  const activeImage = images.find((attachment) => imageKey(attachment) === activeImageId) || null;

  const closeLightbox = () => setActiveImageId(null);
  const moveLightbox = (offset) => {
    setActiveImageId((currentId) => {
      const currentImages = imagesRef.current;
      if (currentImages.length < 2) return currentId;
      const currentIndex = currentImages.findIndex((attachment) => imageKey(attachment) === currentId);
      const nextIndex = ((currentIndex < 0 ? 0 : currentIndex) + offset + currentImages.length) % currentImages.length;
      return imageKey(currentImages[nextIndex]);
    });
  };

  useEffect(() => {
    if (activeImageId !== null && !activeImage) setActiveImageId(null);
  }, [activeImage, activeImageId]);

  const lightboxOpen = activeImage !== null;
  useEffect(() => {
    if (!lightboxOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusFrame = requestAnimationFrame(() => closeRef.current?.focus());
    const handleKeyDown = (event) => {
      // The image dialog owns keyboard input while open, including editor shortcuts.
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        closeLightbox();
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        moveLightbox(-1);
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        moveLightbox(1);
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll('button:not(:disabled)') || []);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      cancelAnimationFrame(focusFrame);
      window.removeEventListener('keydown', handleKeyDown, true);
      document.body.style.overflow = previousOverflow;
      if (triggerRef.current?.isConnected) triggerRef.current.focus({ preventScroll: true });
    };
  }, [lightboxOpen]);

  if (!attachments.length) return null;
  const visibleAttachments = compact && !editable ? attachments.slice(0, 3) : attachments;
  const remaining = attachments.length - visibleAttachments.length;

  return (
    <div className={`feature-media-grid${compact ? ' compact' : ''}${editable ? ' editable' : ''}`}>
      {visibleAttachments.map((attachment) => {
        const format = attachment.imageFormat ? featureDetailImageStyle(attachment.imageFormat) : {};
        const removal = removeLabel?.(attachment);
        return <article className={`feature-media-item ${attachment.kind}`} key={imageKey(attachment)}>
          {attachment.kind === 'image' ? (
            <button
              type="button"
              className="feature-media-open"
              style={{ aspectRatio: format.aspectRatio === 'auto' ? undefined : format.aspectRatio }}
              aria-label={t('media.view', { file: attachment.original_name })}
              onClick={(event) => {
                triggerRef.current = event.currentTarget;
                setActiveImageId(imageKey(attachment));
              }}
            >
              <img src={attachment.url} style={{ objectFit: format.objectFit }} alt={`${name} · ${attachment.original_name}`} loading="lazy" decoding="async" />
            </button>
          ) : (
            <video src={attachment.url} controls playsInline preload="metadata" aria-label={`${name} · ${attachment.original_name}`} />
          )}
          {!compact ? <div className="feature-media-meta"><span title={attachment.original_name}>{attachment.original_name}</span><small>{formatFileSize(attachment.size_bytes)}</small></div> : null}
          {editable ? (
            <button type="button" className="feature-media-delete" onClick={() => onDelete?.(attachment)} disabled={deleteDisabled || deletingId === attachment.id} aria-label={removal || t('media.remove', { file: attachment.original_name })} title={removal || t('media.delete')}>
              <Trash2 size={14} />
            </button>
          ) : null}
        </article>;
      })}
      {remaining > 0 ? <span className="feature-media-more">{t('media.more', { n: remaining })}</span> : null}
      {activeImage && typeof document !== 'undefined' ? createPortal(
        <div className="feature-media-lightbox" onMouseDown={(event) => { if (event.target === event.currentTarget) closeLightbox(); }}>
          <section ref={dialogRef} className="feature-media-lightbox-dialog" role="dialog" aria-modal="true" aria-label={t('media.viewer', { name })}>
            <header>
              <strong title={activeImage.original_name}>{activeImage.original_name}</strong>
              <span>{images.findIndex((attachment) => imageKey(attachment) === imageKey(activeImage)) + 1} / {images.length}</span>
              <button ref={closeRef} type="button" onClick={closeLightbox} aria-label={t('media.close')} title={t('common.close')}><X size={22} /></button>
            </header>
            <div className="feature-media-lightbox-stage">
              {images.length > 1 ? <button type="button" className="feature-media-lightbox-previous" onClick={() => moveLightbox(-1)} aria-label={t('media.prev')} title={t('media.prev')}><ChevronLeft size={28} /></button> : null}
              <img src={activeImage.url} alt={`${name} · ${activeImage.original_name}`} />
              {images.length > 1 ? <button type="button" className="feature-media-lightbox-next" onClick={() => moveLightbox(1)} aria-label={t('media.next')} title={t('media.next')}><ChevronRight size={28} /></button> : null}
            </div>
          </section>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
