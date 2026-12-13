import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Bold, BringToFront, ChevronDown, Ellipsis, ImagePlus, Images, Italic, LayoutTemplate, LoaderCircle, Magnet, MapPin, SendToBack, Trash2, Type, Underline, X } from 'lucide-react';
import { detailParagraphFormat, detailTextOptions, detailFontSizes, featureDetailFontSize, featureDetailTextStyle, featureDetailImageStyle, getFeatureDetailBlocks, getFeatureDetailCanvasCards, removeDetailCard, hasFeatureDetailCanvas } from '../../../shared/feature-details.js';
import { validateMediaSelection } from '../FeatureMediaGallery.jsx';
import FeatureDetailCanvasCard from './FeatureDetailCanvasCard.jsx';
import './feature-detail-editor.css';

const MAX_BLOCKS = 60;
const PHOTO_FORMATS = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', '.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'];
const BLOCK_DRAG_TYPE = 'application/x-open-my-map-detail-block';
const IMAGE_DRAG_TYPE = 'application/x-open-my-map-detail-image';
const TEXT_DRAG_TYPE = 'application/x-open-my-map-detail-text';
const CONTENT_EDGES = ['top', 'right', 'bottom', 'left'];
const makeId = () => `detail-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
const newText = (text = '', runs) => ({ id: makeId(), type: 'text', text, ...(runs?.length ? { runs } : {}) });
const imageBlock = (image) => ({ id: makeId(), type: 'images', images: [image] });
const newImage = (attachmentId) => imageBlock({ attachmentId: Number(attachmentId), caption: '' });
const clampWidth = (value) => Math.max(25, Math.min(100, Math.round(Number(value) || 100)));

function runFlags(run) { return `${run.bold ? 1 : 0}${run.italic ? 1 : 0}${run.underline ? 1 : 0}`; }

function mergeRuns(runs) {
  const merged = [];
  for (const source of runs) {
    const text = String(source.text || '');
    if (!text) continue;
    const run = { text, ...(source.bold ? { bold: true } : {}), ...(source.italic ? { italic: true } : {}), ...(source.underline ? { underline: true } : {}) };
    const previous = merged.at(-1);
    if (previous && runFlags(previous) === runFlags(run)) previous.text += run.text;
    else merged.push(run);
  }
  return merged;
}

function normalizedRuns(block) {
  const text = String(block.text || '');
  if (!Array.isArray(block.runs) || block.runs.map((run) => String(run.text || '')).join('') !== text) return text ? [{ text }] : [];
  return mergeRuns(block.runs);
}

function runsSignature(runs) {
  return JSON.stringify(runs.map((run) => [run.text, Boolean(run.bold), Boolean(run.italic), Boolean(run.underline)]));
}

function sliceRuns(runs, start, end) {
  let offset = 0;
  const result = [];
  for (const run of runs) {
    const next = offset + run.text.length;
    const from = Math.max(start, offset);
    const to = Math.min(end, next);
    if (from < to) result.push({ ...run, text: run.text.slice(from - offset, to - offset) });
    offset = next;
  }
  return mergeRuns(result);
}

function formatRuns(runs, start, end, flag) {
  const selected = sliceRuns(runs, start, end);
  const remove = selected.length > 0 && selected.every((run) => run[flag]);
  const total = runs.reduce((sum, run) => sum + run.text.length, 0);
  return mergeRuns([...sliceRuns(runs, 0, start), ...selected.map((run) => ({ ...run, [flag]: !remove || undefined })), ...sliceRuns(runs, end, total)]);
}

function selectionOffsets(root) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return null;
  const range = selection.getRangeAt(0);
  const beforeStart = document.createRange();
  beforeStart.selectNodeContents(root); beforeStart.setEnd(range.startContainer, range.startOffset);
  const beforeEnd = document.createRange();
  beforeEnd.selectNodeContents(root); beforeEnd.setEnd(range.endContainer, range.endOffset);
  return { start: beforeStart.toString().length, end: beforeEnd.toString().length };
}

function textOffsetAtPoint(root, x, y) {
  const position = document.caretPositionFromPoint?.(x, y);
  const fallback = position ? null : document.caretRangeFromPoint?.(x, y);
  const node = position?.offsetNode ?? fallback?.startContainer;
  const offset = position?.offset ?? fallback?.startOffset;
  if (!node || !root.contains(node)) return root.textContent.length;
  const before = document.createRange();
  before.selectNodeContents(root);
  before.setEnd(node, offset);
  return before.toString().length;
}

function restoreSelection(root, start, end) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let offset = 0;
  let startNode = root; let startOffset = 0; let endNode = root; let endOffset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const next = offset + node.data.length;
    if (start >= offset && start <= next) { startNode = node; startOffset = start - offset; }
    if (end >= offset && end <= next) { endNode = node; endOffset = end - offset; break; }
    offset = next;
  }
  const range = document.createRange();
  range.setStart(startNode, Math.min(startOffset, startNode.length ?? 0));
  range.setEnd(endNode, Math.min(endOffset, endNode.length ?? 0));
  const selection = window.getSelection();
  selection.removeAllRanges(); selection.addRange(range);
}

function readEditorRuns(root) {
  const output = [];
  const walk = (node, flags = {}) => {
    if (node.nodeType === Node.TEXT_NODE) { output.push({ text: node.data, ...flags }); return; }
    if (!(node instanceof Element)) return;
    if (node.tagName === 'BR') { output.push({ text: '\n', ...flags }); return; }
    const nextFlags = {
      bold: flags.bold || ['B', 'STRONG'].includes(node.tagName) || node.dataset.bold === 'true',
      italic: flags.italic || ['I', 'EM'].includes(node.tagName) || node.dataset.italic === 'true',
      underline: flags.underline || node.tagName === 'U' || node.dataset.underline === 'true',
    };
    if (['DIV', 'P'].includes(node.tagName) && output.length && !output.at(-1).text.endsWith('\n')) output.push({ text: '\n', ...flags });
    node.childNodes.forEach((child) => walk(child, nextFlags));
  };
  root.childNodes.forEach((child) => walk(child));
  return mergeRuns(output);
}

const DirectTextEditor = forwardRef(function DirectTextEditor({ block, label, placeholder, onChange, onSelection, onTextDrag, onDragEnd, onDropAtText, onPointerDrop }, ref) {
  const rootRef = useRef(null);
  const lastSignatureRef = useRef('');
  const lastSelectionRef = useRef({ start: 0, end: 0 });
  const pointerDragRef = useRef(null);
  const runs = normalizedRuns(block);
  const signature = runsSignature(runs);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || signature === lastSignatureRef.current) return;
    const fragment = document.createDocumentFragment();
    for (const run of runs) {
      const span = document.createElement('span');
      span.textContent = run.text;
      if (run.bold) { span.dataset.bold = 'true'; span.style.fontWeight = '700'; }
      if (run.italic) { span.dataset.italic = 'true'; span.style.fontStyle = 'italic'; }
      if (run.underline) { span.dataset.underline = 'true'; span.style.textDecoration = 'underline'; }
      fragment.append(span);
    }
    root.replaceChildren(fragment);
    lastSignatureRef.current = signature;
  }, [runs, signature]);

  const reportSelection = () => {
    const range = selectionOffsets(rootRef.current);
    if (!range) return;
    lastSelectionRef.current = range;
    onSelection(block.id, range);
  };

  useImperativeHandle(ref, () => ({
    focusAt(x, y) {
      const root = rootRef.current;
      const offset = textOffsetAtPoint(root, x, y);
      root.focus({ preventScroll: true });
      restoreSelection(root, offset, offset);
      reportSelection();
    },
    applyFormat(flag) {
      const root = rootRef.current;
      const selection = selectionOffsets(root) || lastSelectionRef.current;
      const range = selection.start !== selection.end ? selection : { start: 0, end: block.text.length };
      if (!range.end) return;
      const nextRuns = formatRuns(readEditorRuns(root), range.start, range.end, flag);
      lastSignatureRef.current = '';
      onChange({ ...block, text: nextRuns.map((run) => run.text).join(''), runs: nextRuns });
      requestAnimationFrame(() => { root.focus({ preventScroll: true }); restoreSelection(root, range.start, range.end); reportSelection(); });
    },
  }));

  return <p ref={rootRef} style={featureDetailTextStyle(block)} className="feature-detail-text feature-detail-text-editor" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={label} data-placeholder={placeholder} data-text-editor={block.id}
    onFocus={reportSelection} onKeyUp={reportSelection} onMouseUp={reportSelection} onSelect={reportSelection} onDragEnd={onDragEnd}
    onPointerDown={(event) => {
      if (event.button !== 0) return;
      const offsets = selectionOffsets(event.currentTarget);
      if (!offsets || offsets.start === offsets.end) return;
      const bounds = [...window.getSelection().getRangeAt(0).getClientRects()];
      if (!bounds.some((rect) => event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom)) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      pointerDragRef.current = { blockId: block.id, ...offsets, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    }}
    onPointerMove={(event) => {
      const pending = pointerDragRef.current;
      if (!pending || pending.pointerId !== event.pointerId) return;
      if (!pending.moved && Math.hypot(event.clientX - pending.x, event.clientY - pending.y) >= 6) {
        pending.moved = true;
        onTextDrag(pending);
      }
      if (pending.moved) {
        const panel = event.currentTarget.closest('.feature-detail-word-panel');
        const rect = panel?.getBoundingClientRect();
        if (rect && event.clientY > rect.bottom - 36) panel.scrollBy(0, 18);
        else if (rect && event.clientY < rect.top + 36) panel.scrollBy(0, -18);
      }
    }}
    onPointerUp={(event) => {
      const pending = pointerDragRef.current;
      if (!pending || pending.pointerId !== event.pointerId) return;
      pointerDragRef.current = null;
      if (pending.moved) onPointerDrop(pending, event.clientX, event.clientY);
      else {
        const offset = textOffsetAtPoint(event.currentTarget, event.clientX, event.clientY);
        restoreSelection(event.currentTarget, offset, offset);
        reportSelection();
      }
      onDragEnd();
    }}
    onPointerCancel={() => { pointerDragRef.current = null; onDragEnd(); }}
    onDragStart={(event) => {
      const range = selectionOffsets(event.currentTarget);
      if (!range || range.start === range.end) return;
      event.dataTransfer.setData(TEXT_DRAG_TYPE, JSON.stringify({ blockId: block.id, start: range.start, end: range.end }));
      event.dataTransfer.setData('text/plain', normalizedRuns(block).map((run) => run.text).join('').slice(range.start, range.end));
      event.dataTransfer.effectAllowed = 'move';
      onTextDrag({ blockId: block.id, start: range.start, end: range.end });
    }}
    onDragOver={(event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = Array.from(event.dataTransfer.types).some((type) => [BLOCK_DRAG_TYPE, IMAGE_DRAG_TYPE, TEXT_DRAG_TYPE].includes(type)) ? 'move' : 'copy';
    }}
    onDrop={(event) => {
      event.preventDefault();
      onDropAtText(event.dataTransfer, block.id, textOffsetAtPoint(event.currentTarget, event.clientX, event.clientY));
    }}
    onInput={(event) => {
      const nextRuns = readEditorRuns(event.currentTarget);
      lastSignatureRef.current = runsSignature(nextRuns);
      const range = selectionOffsets(event.currentTarget);
      if (range) { lastSelectionRef.current = range; onSelection(block.id, range); }
      onChange({ ...block, text: nextRuns.map((run) => run.text).join(''), runs: nextRuns });
    }}
    onPaste={(event) => { event.preventDefault(); document.execCommand('insertText', false, event.clipboardData.getData('text/plain')); }} />;
});

function moveBlockToIndex(items, id, insertionIndex) {
  const source = items.findIndex((item) => item.id === id);
  if (source < 0) return items;
  const copy = [...items];
  const [item] = copy.splice(source, 1);
  const target = Math.max(0, Math.min(copy.length, insertionIndex - (source < insertionIndex ? 1 : 0)));
  copy.splice(target, 0, item);
  return copy;
}

function moveImageToIndex(items, blockId, imageIndex, insertionIndex) {
  const sourceIndex = items.findIndex((item) => item.id === blockId && item.type === 'images');
  const source = items[sourceIndex];
  const image = source?.images[imageIndex];
  if (!image) return items;
  if (source.images.length === 1) return moveBlockToIndex(items, blockId, insertionIndex);
  if (items.length >= MAX_BLOCKS) return items;
  const copy = [...items];
  copy[sourceIndex] = { ...source, images: source.images.filter((_, index) => index !== imageIndex) };
  const target = Math.max(0, Math.min(copy.length, insertionIndex));
  copy.splice(target, 0, imageBlock(image));
  return copy;
}

function moveTextToIndex(items, payload, insertionIndex) {
  const sourceIndex = items.findIndex((item) => item.id === payload.blockId && item.type === 'text');
  const source = items[sourceIndex];
  if (!source || payload.start >= payload.end) return items;
  const sourceRuns = normalizedRuns(source);
  const selectedRuns = sliceRuns(sourceRuns, payload.start, payload.end);
  if (!selectedRuns.length) return items;
  const total = sourceRuns.reduce((sum, run) => sum + run.text.length, 0);
  const remainingRuns = mergeRuns([...sliceRuns(sourceRuns, 0, payload.start), ...sliceRuns(sourceRuns, payload.end, total)]);
  if (remainingRuns.length && items.length >= MAX_BLOCKS) return items;
  const copy = [...items];
  if (remainingRuns.length) copy[sourceIndex] = { ...source, text: remainingRuns.map((run) => run.text).join(''), runs: remainingRuns };
  else copy.splice(sourceIndex, 1);
  const target = Math.max(0, Math.min(copy.length, insertionIndex - (!remainingRuns.length && sourceIndex < insertionIndex ? 1 : 0)));
  copy.splice(target, 0, { ...newText(selectedRuns.map((run) => run.text).join(''), selectedRuns), ...detailParagraphFormat(source) });
  return copy;
}

function replaceRuns(block, runs) {
  return { ...block, text: runs.map((run) => run.text).join(''), runs };
}

function insertTextAtOffset(items, target, offset, added) {
  const runs = normalizedRuns(target);
  return items.map((block) => block.id === target.id
    ? replaceRuns(block, mergeRuns([...sliceRuns(runs, 0, offset), ...added, ...sliceRuns(runs, offset, target.text.length)]))
    : block);
}

function moveTextAtOffset(items, payload, target, offset) {
  const source = items.find((block) => block.id === payload.blockId && block.type === 'text');
  const { start, end } = payload;
  if (!source || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > source.text.length) return items;
  const same = source.id === target.id;
  if (same && offset >= start && offset <= end) return items;
  const runs = normalizedRuns(source);
  const remaining = replaceRuns(source, mergeRuns([...sliceRuns(runs, 0, start), ...sliceRuns(runs, end, source.text.length)]));
  const afterRemoval = items.map((block) => block.id === source.id ? remaining : block);
  return insertTextAtOffset(afterRemoval, same ? remaining : target, same && offset > end ? offset - (end - start) : offset, sliceRuns(runs, start, end));
}

function moveImageAtOffset(items, payload, target, offset) {
  const index = items.findIndex((block) => block.id === target.id);
  if (offset <= 0 || offset >= target.text.length) {
    return moveImageToIndex(items, payload.blockId, payload.imageIndex, offset <= 0 ? index : index + 1);
  }
  const moved = moveImageToIndex(items, payload.blockId, payload.imageIndex, index + 1);
  if (moved === items || moved.length >= MAX_BLOCKS) return items;
  const runs = normalizedRuns(target);
  const right = replaceRuns({ ...newText(), ...detailParagraphFormat(target) }, sliceRuns(runs, offset, target.text.length));
  const nextIndex = moved.findIndex((block) => block.id === target.id);
  return moved.flatMap((block, position) => {
    if (position === nextIndex) return [replaceRuns(block, sliceRuns(runs, 0, offset))];
    if (position === nextIndex + 1) return [block, right];
    return [block];
  });
}

function cleanBlocks(blocks, openingBlocks, positions) {
  const openingIntroId = openingBlocks.find((block) => block.type === 'text')?.id;
  return blocks.flatMap((block) => {
    if (block.type === 'divider') {
      const canvas = positions?.get(block.id);
      return [{ id: block.id, type: 'divider', line: block.line, ...(canvas ? { canvas } : {}) }];
    }
    if (block.type === 'text') {
      const sourceRuns = normalizedRuns(block);
      const raw = sourceRuns.map((run) => run.text).join('');
      const value = raw.trim();
      if (!value && block.id !== openingIntroId) return [];
      const start = value ? raw.indexOf(value) : 0;
      const cleanRuns = value ? sliceRuns(sourceRuns, start, start + value.length) : [];
      const canvas = positions?.get(block.id);
      return [{ id: block.id, type: 'text', text: value, ...detailParagraphFormat(block), ...(cleanRuns.some((run) => run.bold || run.italic || run.underline) ? { runs: cleanRuns } : {}), ...(canvas ? { canvas } : {}) }];
    }
    const images = block.images.slice(0, 2).map((image, index) => {
      const width = clampWidth(image.width);
      const canvas = positions?.get(`${block.id}:${index}`);
      return { attachmentId: Number(image.attachmentId), caption: String(image.caption || '').trim(), aspect: image.aspect, fit: image.fit, ...(width !== 100 ? { width } : {}), ...(canvas ? { canvas } : {}) };
    });
    return images.length ? [{ id: block.id, type: 'images', images }] : [];
  });
}

function putCanvasPositions(items, positions) {
  return items.map((item) => item.type !== 'images'
    ? { ...item, canvas: positions.get(item.id) ?? item.canvas }
    : { ...item, images: item.images.map((image, index) => ({ ...image, canvas: positions.get(`${item.id}:${index}`) ?? image.canvas })) });
}

export default function FeatureDetailEditor({ feature, lang = 'zh', compactTools = false, onClose, onSave, onUpload, embedded = false }) {
  const text = (zh, en) => lang === 'en' ? en : zh;
  const [name, setName] = useState(feature.name || '');
  const [blocks, setBlocks] = useState(() => getFeatureDetailBlocks(feature));
  const openingBlocks = useRef(blocks);
  const initialCanvasMode = useRef(!blocks.length || !Array.isArray(feature.detail_blocks) || hasFeatureDetailCanvas(blocks));
  const [canvasMode, setCanvasMode] = useState(initialCanvasMode.current);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const photoRatios = useRef(new Map());
  const [attachments, setAttachments] = useState(feature.attachments || []);
  const [pairChoices, setPairChoices] = useState({});
  const [selectedBlockId, setSelectedBlockId] = useState(blocks[0]?.id || null);
  const [selectedImageKey, setSelectedImageKey] = useState(blocks[0]?.type === 'images' ? `${blocks[0].id}:0` : null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState(null);
  const [dropIndex, setDropIndex] = useState(null);
  const uploadedPhotoId = useRef(null);
  const moreRef = useRef(null);
  const closeRef = useRef(null);
  const dialogRef = useRef(null);
  const openerRef = useRef(typeof document === 'undefined' ? null : document.activeElement);
  const blockDragRef = useRef(null);
  const resizeRef = useRef(null);
  const textEditorRefs = useRef(new Map());

  useEffect(() => {
    if (embedded) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = previousOverflow;
      if (openerRef.current?.isConnected) openerRef.current.focus({ preventScroll: true });
    };
  }, [embedded]);

  useEffect(() => {
    const id = uploadedPhotoId.current;
    if (uploading || !id) return;
    uploadedPhotoId.current = null;
    const photo = dialogRef.current?.querySelector('[data-canvas-card="' + id + ':0"], [data-detail-block-id="' + id + '"]');
    const panel = photo?.closest('.feature-detail-word-panel');
    if (panel) {
      const viewport = panel.getBoundingClientRect();
      const photoTop = photo.getBoundingClientRect().top;
      if (photoTop < viewport.top || photoTop > viewport.bottom - 100) panel.scrollTop += photoTop - viewport.top - 12;
    }
  }, [blocks, uploading]);

  const images = useMemo(() => attachments.filter((item) => item.kind === 'image'), [attachments]);
  const imagesById = useMemo(() => new Map(images.map((item) => [Number(item.id), item])), [images]);
  const placed = useMemo(() => new Set(blocks.flatMap((block) => block.type === 'images' ? block.images.map((image) => Number(image.attachmentId)) : [])), [blocks]);
  const unused = images.filter((item) => !placed.has(Number(item.id)));
  const selectedBlock = blocks.find((block) => block.id === selectedBlockId);
  const selectedImageIndex = selectedBlock?.type === 'images'
    ? selectedBlock.images.findIndex((_, index) => selectedImageKey === `${selectedBlock.id}:${index}`) : -1;
  const selectedImage = selectedBlock?.images?.[selectedImageIndex];
  const canvasCards = canvasMode ? getFeatureDetailCanvasCards(blocks, photoRatios.current) : [];

  const update = (id, updater) => setBlocks((items) => items.map((item) => item.id === id ? updater(item) : item));
  const rememberPhotoSize = (key, image) => {
    if (image.naturalWidth && image.naturalHeight) photoRatios.current.set(key, image.naturalHeight / image.naturalWidth);
  };
  const switchLayout = (useCanvas) => {
    if (useCanvas === canvasMode) return;
    if (useCanvas) {
      dialogRef.current?.querySelectorAll('img[data-detail-photo]').forEach((image) => rememberPhotoSize(image.dataset.detailPhoto, image));
      const positions = new Map(getFeatureDetailCanvasCards(blocks, photoRatios.current).map((card) => [card.key, card.position]));
      setBlocks((items) => putCanvasPositions(items, positions));
    }
    setCanvasMode(useCanvas);
  };
  const insertAtSelection = (item) => {
    if (blocks.length >= MAX_BLOCKS) return;
    setSelectedBlockId(item.id);
    setSelectedImageKey(item.type === 'images' ? `${item.id}:0` : null);
    setBlocks((items) => {
      if (items.length >= MAX_BLOCKS) return items;
      const index = items.findIndex((block) => block.id === selectedBlockId);
      const at = index < 0 ? items.length : index + 1;
      return [...items.slice(0, at), item, ...items.slice(at)];
    });
  };

  const addText = () => {
    const block = newText();
    insertAtSelection(block);
    requestAnimationFrame(() => dialogRef.current?.querySelector('[data-text-editor="' + block.id + '"]')?.focus());
  };

  const upload = async (files) => {
    if (busy || uploading || !files.length) return;
    setError(''); setNotice('');
    if (files.some((file) => !PHOTO_FORMATS.includes(file.type) && !PHOTO_FORMATS.some((format) => format.startsWith('.') && file.name.toLowerCase().endsWith(format)))) {
      setError(text('请选择 JPG、PNG、WebP、GIF 或 AVIF 图片。', 'Choose a JPG, PNG, WebP, GIF or AVIF image.'));
      return;
    }
    const availableSlots = MAX_BLOCKS - blocks.length;
    if (files.length > availableSlots) {
      setError(text('详情放不下这么多照片，请减少选择的数量。', 'Choose fewer photos to fit in this detail.'));
      return;
    }
    setUploading(true);
    try {
      const oldIds = new Set(attachments.map((item) => Number(item.id)));
      const nextAttachments = await onUpload(files);
      setAttachments(nextAttachments);
      const added = nextAttachments.filter((item) => item.kind === 'image' && !oldIds.has(Number(item.id)));
      const inserted = added.slice(0, availableSlots).map((item) => newImage(item.id));
      if (!inserted.length) {
        setNotice(text('请选择支持的图片格式。', 'Choose a supported photo format.'));
        return;
      }
      uploadedPhotoId.current = inserted[0].id;
      selectPhoto(inserted[0].id, 0);
      setBlocks((items) => {
        const index = items.findIndex((block) => block.id === selectedBlockId);
        const start = index < 0 ? items.length : index + 1;
        return [...items.slice(0, start), ...inserted, ...items.slice(start)];
      });
      setNotice(text(`已上传并插入 ${inserted.length} 张照片`, `${inserted.length} photo${inserted.length === 1 ? '' : 's'} uploaded and inserted`));
    } catch (uploadError) { setError(uploadError.message); }
    finally { setUploading(false); }
  };

  const importWord = async (file) => {
    if (!file || busy || uploading) return;
    setUploading(true);
    setNotice('');
    setError('');
    moreRef.current.open = false;
    try {
      const { readWordDocument } = await import('./import-word.js');
      const { entries, files } = await readWordDocument(file, lang, MAX_BLOCKS - blocks.length);
      validateMediaSelection(files, attachments.length, lang);
      const media = files.length ? await onUpload(files) : attachments;
      setAttachments(media);
      const added = entries.map((entry) => {
        if (entry.type === 'text') return { ...entry, id: makeId() };
        const photo = media.find((item) => item.original_name === entry.file.name);
        if (!photo) throw new Error(text('无法匹配 Word 内的图片。', 'Unable to match an embedded photo.'));
        return newImage(photo.id);
      });
      setBlocks((items) => {
        const index = items.findIndex((block) => block.id === selectedBlockId);
        const at = index < 0 ? items.length : index + 1;
        return [...items.slice(0, at), ...added, ...items.slice(at)];
      });
      setSelectedBlockId(added[0].id);
      setSelectedImageKey(added[0].type === 'images' ? `${added[0].id}:0` : null);
      setNotice(text(`已导入 ${added.length} 个内容块，点击保存应用。`, `Imported ${added.length} blocks. Save to apply.`));
    } catch (error) {
      setError(text('Word 导入失败。', 'Word import failed. ') + error.message);
    } finally { setUploading(false); }
  };

  const save = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const updates = { name: name.trim() || text('无标题要素', 'Untitled feature') };
      if (blocks !== openingBlocks.current || canvasMode !== initialCanvasMode.current) {
        const positions = canvasMode ? new Map(canvasCards.map((card) => [card.key, card.position])) : null;
        updates.detail_blocks = cleanBlocks(blocks, openingBlocks.current, positions);
      }
      if (await onSave(updates)) onClose();
    } catch (saveError) { setError(saveError.message); }
    finally { setBusy(false); }
  };

  const dropContent = (event, index) => {
    event.preventDefault();
    const imagePayload = event.dataTransfer.getData(IMAGE_DRAG_TYPE);
    const textPayload = event.dataTransfer.getData(TEXT_DRAG_TYPE);
    const blockId = event.dataTransfer.getData(BLOCK_DRAG_TYPE) || (!imagePayload && !textPayload ? event.dataTransfer.getData('text/plain') : '');
    if (imagePayload) {
      try { const payload = JSON.parse(imagePayload); setBlocks((items) => moveImageToIndex(items, payload.blockId, payload.imageIndex, index)); } catch { /* Ignore malformed drag data. */ }
    } else if (textPayload) {
      try { setBlocks((items) => moveTextToIndex(items, JSON.parse(textPayload), index)); } catch { /* Ignore malformed drag data. */ }
    } else if (blockId) setBlocks((items) => moveBlockToIndex(items, blockId, index));
    setDragging(null); setDropIndex(null);
  };

  const dropAtText = (transfer, targetId, requestedOffset) => {
    const image = transfer.getData(IMAGE_DRAG_TYPE);
    const textSelection = transfer.getData(TEXT_DRAG_TYPE);
    const blockId = transfer.getData(BLOCK_DRAG_TYPE);
    const plain = transfer.getData('text/plain');
    let payload;
    if (image || textSelection) {
      try { payload = JSON.parse(image || textSelection); } catch { payload = null; }
    }
    setBlocks((items) => {
      const target = items.find((block) => block.id === targetId && block.type === 'text');
      if (!target) return items;
      const offset = Math.min(target.text.length, requestedOffset);
      const index = items.indexOf(target);
      if (image && payload) return moveImageAtOffset(items, payload, target, offset);
      if (textSelection && payload) return moveTextAtOffset(items, payload, target, offset);
      if (blockId) return moveBlockToIndex(items, blockId, offset === 0 ? index : index + 1);
      return plain ? insertTextAtOffset(items, target, offset, [{ text: plain }]) : items;
    });
    setDragging(null); setDropIndex(null);
  };

  const dropSelectedText = (payload, x, y) => {
    const element = document.elementFromPoint(x, y);
    if (!dialogRef.current?.contains(element)) return;
    const targetElement = element.closest('[data-text-editor]');
    const gap = element.closest('[data-detail-drop-index]');
    if (targetElement) {
      const offset = textOffsetAtPoint(targetElement, x, y);
      setBlocks((items) => {
        const target = items.find((block) => block.id === targetElement.dataset.textEditor);
        return target ? moveTextAtOffset(items, payload, target, Math.min(target.text.length, offset)) : items;
      });
    } else if (gap) {
      setBlocks((items) => moveTextToIndex(items, payload, Number(gap.dataset.detailDropIndex)));
    }
  };

  const clearDrag = () => { setDragging(null); setDropIndex(null); };

  const selectPhoto = (blockId, imageIndex) => {
    setSelectedBlockId(blockId);
    setSelectedImageKey(`${blockId}:${imageIndex}`);
  };

  const selectCanvasCard = ({ block, imageIndex }) => {
    if (block.type === 'images') {
      selectPhoto(block.id, imageIndex);
    } else {
      setSelectedBlockId(block.id);
      setSelectedImageKey(null);
    }
  };

  const moveCanvasCard = (card, position) => {
    const positions = new Map(canvasCards.map((item) => [item.key, item.position]));
    const topLayer = Math.max(0, ...canvasCards.map((item) => item.position.z || 0));
    positions.set(card.key, { ...position, z: Math.min(1000000, topLayer + 1) });
    setBlocks((items) => putCanvasPositions(items, positions));
  };

  const changeLayer = (front) => {
    const key = selectedImageKey || selectedBlockId;
    const ordered = [...canvasCards].sort((a, b) => (a.position.z || 0) - (b.position.z || 0));
    const card = ordered.find((item) => item.key === key);
    if (!card) return;
    const rest = ordered.filter((item) => item !== card);
    const layers = front ? [...rest, card] : [card, ...rest];
    const positions = new Map(layers.map((item, z) => [item.key, { ...item.position, z }]));
    setBlocks((items) => putCanvasPositions(items, positions));
  };

  const deleteSelection = () => {
    setBlocks((items) => removeDetailCard(items, selectedBlockId, selectedImage ? selectedImageIndex : undefined));
    setSelectedBlockId(null);
    setSelectedImageKey(null);
  };

  const startBlockDrag = (event, id, imageIndex) => {
    if (event.button !== 0 || busy) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    blockDragRef.current = { id, imageIndex, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    setSelectedBlockId(id);
  };

  const dropIndexAt = (x, y) => {
    const element = document.elementFromPoint(x, y);
    if (!dialogRef.current?.contains(element)) return null;
    const gap = element.closest('[data-detail-drop-index]');
    if (gap) return Number(gap.dataset.detailDropIndex);
    const target = element.closest('[data-detail-block-id]');
    if (!target) return null;
    const index = blocks.findIndex((block) => block.id === target.dataset.detailBlockId);
    if (index < 0) return null;
    const rect = target.getBoundingClientRect();
    return y < rect.top + rect.height / 2 ? index : index + 1;
  };

  const moveBlockDrag = (event) => {
    const drag = blockDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      setDragging({ kind: 'block', id: drag.id });
    }
    const panel = event.currentTarget.closest('.feature-detail-word-panel');
    const rect = panel?.getBoundingClientRect();
    if (rect && event.clientY > rect.bottom - 36) panel.scrollBy(0, 18);
    else if (rect && event.clientY < rect.top + 36) panel.scrollBy(0, -18);
    setDropIndex(dropIndexAt(event.clientX, event.clientY));
  };

  const endBlockDrag = (event) => {
    const drag = blockDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    blockDragRef.current = null;
    if (drag.moved && event.type === 'pointerup') {
      const index = dropIndexAt(event.clientX, event.clientY);
      if (index !== null) setBlocks((items) => drag.imageIndex == null
        ? moveBlockToIndex(items, drag.id, index)
        : moveImageToIndex(items, drag.id, drag.imageIndex, index));
    }
    clearDrag();
  };

  const updateImage = (blockId, imageIndex, changes) => update(blockId, (block) => ({
    ...block,
    images: block.images.map((image, index) => index === imageIndex ? { ...image, ...changes } : image),
  }));

  const beginResize = (event, blockId, imageIndex, width, edge) => {
    if (event.button !== 0 || busy) return;
    event.preventDefault(); event.stopPropagation();
    const slot = event.currentTarget.closest('.feature-detail-image-slot');
    const photo = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!slot || !photo?.width || !photo.height) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const horizontal = edge === 'left' || edge === 'right';
    // The centered image moves half its width at either side. Its top edge
    // stays fixed, so vertical drags scale against the current photo height.
    const scale = horizontal ? 200 / slot.getBoundingClientRect().width : width / photo.height;
    resizeRef.current = {
      blockId, imageIndex, horizontal, pointerId: event.pointerId, startWidth: width,
      start: horizontal ? event.clientX : event.clientY, scale: edge === 'left' || edge === 'top' ? -scale : scale,
    };
    selectPhoto(blockId, imageIndex);
  };
  const resizeImage = (event) => {
    const resize = resizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    const position = resize.horizontal ? event.clientX : event.clientY;
    updateImage(resize.blockId, resize.imageIndex, { width: clampWidth(resize.startWidth + (position - resize.start) * resize.scale) });
  };
  const endResize = (event) => { if (resizeRef.current?.pointerId === event.pointerId) resizeRef.current = null; };

  const renderDropZone = (index) => <div key={`drop-${index}`} className={`feature-detail-drop-zone${dropIndex === index ? ' is-active' : ''}`} data-detail-drop-index={index}
    onDragEnter={() => setDropIndex(index)} onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDropIndex(index); }}
    onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDropIndex(null); }} onDrop={(event) => dropContent(event, index)}>
    <span>{text('放到这里', 'Drop here')}</span>
  </div>;

  const photoLayoutTools = !canvasMode && selectedBlock?.type === 'images' ? renderPhotoLayout(selectedBlock) : null;

  function renderPhotoLayout(block) {
    const pairOptions = [
      ...unused.map((item) => ({ value: `attachment:${item.id}`, label: item.original_name })),
      ...blocks.filter((item) => item.id !== block.id && item.type === 'images' && item.images.length === 1).map((item) => ({
        value: `block:${item.id}`,
        label: text(`${imagesById.get(Number(item.images[0].attachmentId))?.original_name || '照片'}（移到并排）`, `${imagesById.get(Number(item.images[0].attachmentId))?.original_name || 'Photo'} (move into pair)`),
      })),
    ];
    const addPair = () => {
      const choice = pairChoices[block.id];
      if (!choice) return;
      setBlocks((items) => {
        if (choice.startsWith('block:')) {
          const sourceId = choice.slice(6);
          const source = items.find((item) => item.id === sourceId && item.type === 'images' && item.images.length === 1);
          if (!source) return items;
          return items.map((item) => item.id === block.id ? { ...item, images: [...item.images, source.images[0]] } : item).filter((item) => item.id !== sourceId);
        }
        const attachmentId = Number(choice.slice(11));
        return items.map((item) => item.id === block.id ? { ...item, images: [...item.images, { attachmentId, caption: '' }] } : item);
      });
      setPairChoices((current) => ({ ...current, [block.id]: '' }));
    };
    if (block.images.length === 1 && !pairOptions.length) return null;
    return <div className="feature-detail-photo-layout-options" key={block.id}>
        {block.images.length === 1 ? <>
          <select value={pairChoices[block.id] || ''} onChange={(event) => setPairChoices((current) => ({ ...current, [block.id]: event.target.value }))} aria-label={text('选择并排照片', 'Choose side-by-side photo')}>
            <option value="">{text('与另一张照片并排', 'Place beside another photo')}</option>
            {pairOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <button type="button" disabled={!pairChoices[block.id]} onClick={addPair}><Images size={14} />{text('并排', 'Pair')}</button>
        </> : <button type="button" disabled={blocks.length >= MAX_BLOCKS} onClick={() => setBlocks((items) => items.flatMap((item) => item.id === block.id ? item.images.map(imageBlock) : [item]))}>{text('拆成单图', 'Split photos')}</button>}
    </div>;
  }

  const renderImageBlock = (block) => <div className={`feature-detail-images count-${block.images.length}`}>
    {block.images.map((image, imageIndex) => {
      const attachment = imagesById.get(Number(image.attachmentId));
      const key = `${block.id}:${imageIndex}`;
      const width = clampWidth(image.width);
      const selected = selectedImageKey === key;
      return <figure className="feature-detail-image-slot" key={key}>
        <div className="feature-detail-image-body" style={{ width: `${width}%` }}>
          <div className={`feature-detail-image-frame${selected ? ' is-selected' : ''}`} tabIndex={0}
            aria-label={text(`照片 ${imageIndex + 1}，宽度 ${width}%`, `Photo ${imageIndex + 1}, width ${width}%`)}
            aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" data-image-width={width}
            onFocus={() => selectPhoto(block.id, imageIndex)} onClick={() => selectPhoto(block.id, imageIndex)}
            onKeyDown={(event) => {
              if (!event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
              event.preventDefault();
              const step = event.key === 'ArrowLeft' ? -5 : 5;
              updateImage(block.id, imageIndex, { width: clampWidth(width + step) });
            }}>
            {attachment ? <img style={featureDetailImageStyle(image)} src={attachment.url} alt={attachment.original_name} data-detail-photo={key} draggable
              onPointerDown={(event) => {
                if (event.pointerType !== 'mouse' && selected) startBlockDrag(event, block.id, imageIndex);
              }}
              onPointerMove={moveBlockDrag} onPointerUp={endBlockDrag} onPointerCancel={endBlockDrag}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData(IMAGE_DRAG_TYPE, JSON.stringify({ blockId: block.id, imageIndex }));
                setDragging({ kind: 'image', id: key });
              }} onDragEnd={clearDrag}
            /> : <div className="feature-detail-missing">{text('照片已不存在', 'Photo unavailable')}</div>}
            {CONTENT_EDGES.map((edge) => <span key={edge} className={`feature-detail-edge image-edge edge-${edge}`} data-image-edge={edge} aria-hidden="true"
              onPointerDown={(event) => beginResize(event, block.id, imageIndex, width, edge)}
              onPointerMove={resizeImage} onPointerUp={endResize} onPointerCancel={endResize} />)}
          </div>
          {image.caption || selected ? <input className="feature-detail-caption" value={image.caption || ''} maxLength="500" placeholder={text('添加图注', 'Add a caption')}
            aria-label={text(`照片 ${imageIndex + 1} 图注`, `Caption for photo ${imageIndex + 1}`)}
            onFocus={() => selectPhoto(block.id, imageIndex)}
            onChange={(event) => updateImage(block.id, imageIndex, { caption: event.target.value })} /> : null}
        </div>
      </figure>;
    })}
  </div>;

  const renderTextEditor = (block, index) => <DirectTextEditor
    ref={(editor) => { if (editor) textEditorRefs.current.set(block.id, editor); else textEditorRefs.current.delete(block.id); }} block={block}
    label={text(`第 ${index + 1} 段文字`, `Text paragraph ${index + 1}`)} placeholder={text('在这里输入正文…', 'Type your text here…')}
    onSelection={(id) => { setSelectedBlockId(id); setSelectedImageKey(null); }}
    onTextDrag={(payload) => setDragging({ kind: 'text', id: payload.blockId })}
    onDragEnd={clearDrag} onDropAtText={dropAtText} onPointerDrop={dropSelectedText}
    onChange={(next) => update(block.id, () => next)} />;

  const renderCanvasPhoto = (card, selected, resizeEdges) => {
    const { block, content: image, imageIndex, key } = card;
    const attachment = imagesById.get(Number(image.attachmentId));
    return <figure>
      <div className="feature-detail-canvas-photo">
        {attachment ? <img style={featureDetailImageStyle(image)} src={attachment.url} alt={attachment.original_name} draggable={false}
          onLoad={(event) => rememberPhotoSize(key, event.currentTarget)} /> : <div className="feature-detail-missing">{text('照片已不存在', 'Photo unavailable')}</div>}
        {resizeEdges}
      </div>
      {image.caption || selected ? <div className="feature-detail-canvas-caption" data-caption={image.caption}>
        <textarea value={image.caption || ''} rows={1} maxLength={500} placeholder={text('添加图注', 'Add a caption')}
          aria-label={text('照片图注', 'Photo caption')}
          onChange={(event) => updateImage(block.id, imageIndex, { caption: event.target.value })} />
      </div> : null}
    </figure>;
  };

  const setFormat = (field, value) => update(selectedBlock.id, (block) => ({ ...block, [field]: value }));
  const dividerControl = selectedBlock?.type === 'divider' && <select aria-label={text('分割线样式', 'Divider style')} value={selectedBlock.line}
    onChange={(event) => setFormat('line', event.target.value)}>
    <option value="solid">{text('实线', 'Solid')}</option><option value="dashed">{text('虚线', 'Dashed')}</option>
  </select>;
  const alignmentTools = selectedBlock?.type === 'text' && (
    <div className="detail-format-group">
      {[[AlignLeft, 'left', text('文字左对齐', 'Align left')], [AlignCenter, 'center', text('文字居中', 'Align center')], [AlignRight, 'right', text('文字右对齐', 'Align right')]].map(([Icon, align, label]) =>
        <button type="button" key={align} aria-label={label} title={label} aria-pressed={(selectedBlock.align || 'left') === align}
          onClick={() => update(selectedBlock.id, (block) => ({ ...block, align }))}><Icon size={15} /></button>)}
    </div>
  );
  const layerTools = selectedBlock && canvasMode && canvasCards.length > 1 && (
    <div className="detail-layer-tools">
      <button type="button" aria-label={text('置于顶层', 'Bring to front')} title={text('置于顶层', 'Bring to front')} onClick={() => changeLayer(true)}><BringToFront size={15} />{text('置于顶层', 'Bring to front')}</button>
      <button type="button" aria-label={text('置于底层', 'Send to back')} title={text('置于底层', 'Send to back')} onClick={() => changeLayer(false)}><SendToBack size={15} />{text('置于底层', 'Send to back')}</button>
    </div>
  );
  const layoutTools = <>
    <label className="feature-detail-tool feature-detail-native-tool detail-layout-control" title={text('切换排版', 'Change layout')}>
      <LayoutTemplate size={16} aria-hidden="true" /><span aria-hidden="true">{canvasMode ? text('自由画布', 'Canvas') : text('正文排版', 'Document')}</span><ChevronDown size={12} />
      <select aria-label={text('详情排版', 'Detail layout')} value={canvasMode ? 'canvas' : 'document'} onChange={(event) => switchLayout(event.currentTarget.value === 'canvas')}>
        <option value="document">{text('正文排版', 'Document')}</option>
        <option value="canvas">{text('自由画布', 'Free canvas')}</option>
      </select>
    </label>
    {canvasMode ? <button type="button" className="feature-detail-tool detail-snap" aria-label={text('对齐吸附', 'Snap to guides')}
      aria-pressed={snapEnabled} title={text('对齐吸附（按住 Alt 临时关闭）', 'Snap to guides (hold Alt to bypass)')}
      onClick={() => setSnapEnabled((enabled) => !enabled)}><Magnet size={15} /><span>{text('吸附', 'Snap')}</span></button> : null}
  </>;

  return <div className="feature-detail-backdrop"><section ref={dialogRef} className="feature-detail-editor" role="dialog" aria-modal="true" aria-label={text('编辑详情', 'Edit details')}
      onPointerDownCapture={(event) => {
        const menu = moreRef.current;
        if (menu?.open && !menu.contains(event.target)) menu.open = false;
      }}
      onDragOverCapture={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = busy || uploading ? 'none' : 'copy';
      }}
      onDropCapture={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        event.stopPropagation();
        upload(Array.from(event.dataTransfer.files));
      }}
      onPasteCapture={(event) => {
        const files = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'));
        if (!files.length) return;
        event.preventDefault();
        event.stopPropagation();
        upload(files);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          if (moreRef.current?.open) {
            moreRef.current.open = false;
            moreRef.current.querySelector('summary')?.focus();
          } else if (!busy && !uploading) onClose();
        }
        if (event.key === 'Tab') {
          const focusable = Array.from(dialogRef.current?.querySelectorAll('button, input, select, textarea, summary, [contenteditable="true"], [tabindex]') || [])
            .filter((element) => !element.disabled && (element.tabIndex >= 0 || element.isContentEditable) && !element.closest('[inert]') && element.getClientRects().length);
          const first = focusable[0]; const last = focusable.at(-1);
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }}>
      <header className="feature-detail-editor-header">
        <div className="feature-detail-heading">
          <span className="feature-detail-kicker"><MapPin size={13} />{text('要素详情', 'Feature details')}</span>
          <input className="feature-detail-document-title" value={name} maxLength="180" aria-label={text('名称', 'Name')}
            placeholder={text('无标题要素', 'Untitled feature')} disabled={busy || uploading} onChange={(event) => setName(event.currentTarget.value)} />
        </div>
        <div className="feature-detail-header-actions">
          <button type="button" className="primary-button feature-detail-save" onClick={save} disabled={busy || uploading} aria-label={text('保存详情', 'Save details')}>
            {busy ? <LoaderCircle size={15} className="feature-detail-spin" /> : null}{busy ? text('保存中', 'Saving') : text('保存', 'Save')}
          </button>
          <button ref={closeRef} className="feature-detail-tool" type="button" onClick={onClose} disabled={busy || uploading}
            aria-label={text('关闭', 'Close')} title={text('关闭', 'Close')}><X size={18} /></button>
        </div>
      </header>
      <div className="feature-detail-toolbar" role="group" aria-label={text('详情工具', 'Detail tools')} inert={busy || uploading ? true : undefined}>
        <button className="feature-detail-tool detail-insert-tool" type="button" disabled={blocks.length >= MAX_BLOCKS} onClick={addText}
          aria-label={text('文字', 'Text')} title={text('添加文字', 'Add text')}><Type size={17} /><span>{text('文字', 'Text')}</span></button>
        <label className="feature-detail-tool feature-detail-native-tool detail-insert-tool" title={text('上传照片', 'Upload photos')}>
          <ImagePlus size={16} aria-hidden="true" /><span aria-hidden="true">{text('照片', 'Photo')}</span>
          <input type="file" aria-label={text('上传照片', 'Upload photos')} disabled={busy || uploading}
            accept={PHOTO_FORMATS.join(',')} multiple
            onClick={() => { setError(''); setNotice(''); }}
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files);
              event.currentTarget.value = '';
              upload(files);
            }} />
        </label>

        {selectedBlock && <div className="feature-detail-format-controls" role="group"
          aria-label={selectedImage ? text('照片格式', 'Photo format') : selectedBlock.type === 'divider' ? text('分割线', 'Divider') : text('文字格式', 'Text format')}>
          {selectedBlock?.type === 'text' ? <>
            <select aria-label={text('字号', 'Font size')} title={text('字号', 'Font size')} value={featureDetailFontSize(selectedBlock.size)}
              onChange={(event) => {
                const size = Number(event.currentTarget.value);
                update(selectedBlock.id, (block) => ({ ...block, size }));
              }}>
              {detailFontSizes.map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
            <div className="detail-format-group">
              {[[Bold, 'bold', text('加粗', 'Bold')], [Italic, 'italic', text('斜体', 'Italic')], [Underline, 'underline', text('下划线', 'Underline')]].map(([Icon, flag, label]) =>
                <button type="button" key={flag} aria-label={label} title={label} disabled={!selectedBlock.text} onMouseDown={(event) => event.preventDefault()}
                  onClick={() => textEditorRefs.current.get(selectedBlock.id)?.applyFormat(flag)}><Icon size={15} /></button>)}
            </div>
            {!compactTools && alignmentTools}
          </> : selectedImage ? <>
            <select aria-label={text('照片比例', 'Photo aspect ratio')} value={selectedImage.aspect || (selectedBlock.images.length === 2 && !canvasMode ? '' : 'original')}
              onChange={(event) => updateImage(selectedBlock.id, selectedImageIndex, { aspect: event.target.value })}>
              {!selectedImage.aspect && selectedBlock.images.length === 2 && !canvasMode ? <option value="">{text('自动比例', 'Auto aspect')}</option> : null}
              <option value="original">{text('原图比例', 'Original aspect')}</option><option value="square">1 ∶ 1</option>
              <option value="landscape">4 ∶ 3</option><option value="portrait">3 ∶ 4</option>
            </select>
            {selectedImage.aspect && selectedImage.aspect !== 'original' ? <select aria-label={text('填充方式', 'Image fit')} value={selectedImage.fit || 'cover'}
              onChange={(event) => updateImage(selectedBlock.id, selectedImageIndex, { fit: event.target.value })}>
              <option value="cover">{text('裁切填满', 'Crop to fill')}</option><option value="contain">{text('完整显示', 'Fit inside')}</option>
            </select> : null}
          </> : dividerControl}
          <div className="detail-format-group">
            <button type="button" aria-label={text('删除选中内容', 'Delete selected content')} title={text('删除选中内容', 'Delete selected content')} onClick={deleteSelection}><Trash2 size={15} /></button>
          </div>
        </div>}
        {!compactTools && layoutTools}
        <details className="feature-detail-more" ref={moreRef}>
          <summary className="feature-detail-tool" aria-label={text('更多工具', 'More tools')} title={text('更多工具', 'More tools')}><Ellipsis size={18} /></summary>
          <div className="feature-detail-menu">
            {compactTools && layoutTools}
            {compactTools && alignmentTools}
            {layerTools}
            {selectedBlock?.type === 'text' && <fieldset className="detail-paragraph-options"><legend>{text('段落格式', 'Paragraph format')}</legend>
              <label>{text('字体', 'Font')}<select aria-label={text('字体', 'Font')} value={selectedBlock.font || ''} onChange={(event) => setFormat('font', event.target.value || undefined)}>
                <option value="">{text('默认', 'Default')}</option><option value="sans">{text('黑体', 'Sans serif')}</option><option value="serif">{text('宋体', 'Serif')}</option><option value="mono">{text('等宽', 'Monospace')}</option>
              </select></label>
              {[['color', text('文字颜色', 'Text color'), '#141413'], ['background', text('背景色', 'Background'), '#f8f6f1']].map(([field, label, fallback]) =>
                <label key={field}>{label}<input type="color" value={selectedBlock[field] || fallback} onChange={(event) => setFormat(field, event.target.value)} /></label>)}
              {[['lineHeight', text('行距', 'Line spacing'), '×'], ['lineWidth', text('行宽', 'Line width'), '%']].map(([field, label, unit]) =>
                <label key={field}>{label}<select aria-label={label} value={selectedBlock[field] || ''} onChange={(event) => setFormat(field, Number(event.target.value) || undefined)}>
                  <option value="">{text('自动', 'Auto')}</option>{detailTextOptions[field].map(n => <option key={n} value={n}>{n}{unit}</option>)}
                </select></label>)}
              <button type="button" onClick={() => update(selectedBlock.id, (block) => ({ ...block, font: undefined, color: undefined, background: undefined, lineHeight: undefined, lineWidth: undefined }))}>{text('重置段落外观', 'Reset paragraph appearance')}</button>
            </fieldset>}
            <button type="button" disabled={blocks.length >= MAX_BLOCKS} onClick={() => { insertAtSelection({ id: makeId(), type: 'divider', line: 'solid' }); moreRef.current.open = false; }}>{text('插入分割线', 'Insert divider')}</button>
            <label className="feature-detail-tool feature-detail-native-tool">{text('导入 Word 文档 (.docx)', 'Import Word document (.docx)')}
              <input type="file" accept=".docx" aria-label={text('导入 Word 文档', 'Import Word document')} disabled={busy || uploading || blocks.length >= MAX_BLOCKS}
                onChange={(event) => { const file = event.target.files[0]; event.target.value = ''; importWord(file); }} />
            </label>
            {unused.length ? <select value="" disabled={blocks.length >= MAX_BLOCKS} aria-label={text('插入已有照片', 'Insert an existing photo')}
              onChange={(event) => {
                if (event.currentTarget.value) insertAtSelection(newImage(event.currentTarget.value));
                moreRef.current.open = false;
              }}>
              <option value="">{text('插入已有照片', 'Insert an existing photo')}</option>
              {unused.map((item) => <option key={item.id} value={item.id}>{item.original_name}</option>)}
            </select> : null}
            {photoLayoutTools}
          </div>
        </details>
      </div>
      <span className={`feature-detail-feedback${error ? ' is-error' : ''}`} role={error ? 'alert' : 'status'}>{error || notice || (uploading
        ? text('正在处理文件…', 'Processing files…') : '')}</span>
      <section className="feature-detail-word-panel" aria-busy={busy || uploading} inert={busy || uploading ? true : undefined}>
        <article className="feature-detail-document" aria-label={text('详情正文', 'Detail document')}>
          {canvasMode ? <div className="feature-detail-canvas is-editing" aria-label={text('自由画布', 'Free canvas')}>
            {canvasCards.map((card, index) => {
              const isText = card.block.type === 'text';
              const selected = card.block.type === 'images' ? selectedImageKey === card.key : selectedBlockId === card.block.id;
              return <FeatureDetailCanvasCard key={card.key} card={card} selected={selected} snapEnabled={snapEnabled} onSelect={selectCanvasCard} onCommit={moveCanvasCard}
                onClickText={(x, y) => textEditorRefs.current.get(card.block.id)?.focusAt(x, y)}
                label={isText ? text('文字框', 'Text box') : card.block.type === 'divider' ? text('分割线', 'Divider') : text('照片', 'Photo')}>
                {isText ? renderTextEditor(card.block, index) : card.block.type === 'divider'
                  ? <hr className="feature-detail-divider" style={{ borderTopStyle: card.block.line }} /> : (resizeEdges) => renderCanvasPhoto(card, selected, resizeEdges)}
              </FeatureDetailCanvasCard>;
            })}
            {!blocks.length ? <button type="button" className="feature-detail-empty-document" onClick={addText}>{text('添加第一个文字框', 'Add your first text box')}</button> : null}
            <span className="feature-detail-canvas-guide is-vertical" aria-hidden="true" />
            <span className="feature-detail-canvas-guide is-horizontal" aria-hidden="true" />
          </div> : <div className="feature-detail-document-content">
            {renderDropZone(0)}
            {blocks.map((block, index) => <div key={block.id}
              className={`feature-detail-document-block${block.type === 'text' ? ' is-text' : ''}${selectedBlockId === block.id ? ' is-selected' : ''}${dragging?.id === block.id ? ' is-dragging' : ''}`}
              data-detail-block-id={block.id}
              onKeyDown={(event) => {
                if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
                event.preventDefault();
                const indexAfterMove = event.key === 'ArrowUp' ? index - 1 : index + 2;
                setBlocks((items) => moveBlockToIndex(items, block.id, indexAfterMove));
              }}>
              {block.type !== 'images' ? <>
                {block.type === 'text' ? renderTextEditor(block, index) : <button type="button" className="detail-divider-select" aria-label={text('选择分割线', 'Select divider')} onClick={() => { setSelectedBlockId(block.id); setSelectedImageKey(null); }}><span className="feature-detail-divider" style={{ borderTopStyle: block.line }} /></button>}
                {CONTENT_EDGES.map((edge) => <span key={edge} className={`feature-detail-edge text-edge edge-${edge}`} data-text-edge={edge} aria-hidden="true"
                  onPointerDown={(event) => { setSelectedImageKey(null); startBlockDrag(event, block.id); }}
                  onPointerMove={moveBlockDrag} onPointerUp={endBlockDrag} onPointerCancel={endBlockDrag} />)}
              </> : renderImageBlock(block)}
            </div>).flatMap((item, index) => [item, renderDropZone(index + 1)])}
            {!blocks.length ? <button type="button" className="feature-detail-empty-document" onClick={addText}>{text('添加第一个文字框', 'Add your first text box')}</button> : null}
          </div>}
        </article>
      </section>
    </section></div>;
}
