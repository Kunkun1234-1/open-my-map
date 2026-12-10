import { useEffect, useRef, useState } from 'react';
import { featureDetailCanvasCardStyle } from '../../../shared/feature-details.js';

const CANVAS_WIDTH = 1000;
const MAX_Y = 100000;
const MIN_WIDTH = 140;
const SNAP_DISTANCE_PX = 8;
const EDGES = ['top', 'right', 'bottom', 'left'];

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function cleanPosition(value) {
  const width = clamp(Math.round(Number(value?.width) || 480), MIN_WIDTH, CANVAS_WIDTH);
  return {
    x: clamp(Math.round(Number(value?.x) || 0), 0, CANVAS_WIDTH - width),
    y: clamp(Math.round(Number(value?.y) || 0), 0, MAX_Y),
    width,
    ...(Number.isInteger(value?.z) ? { z: value.z } : {}),
  };
}

// Offsets represent the moving card's leading edge, center and trailing edge.
function snapAxis(value, offsets, targets, threshold, min, max) {
  const original = clamp(value, min, max);
  if (threshold < 0) return { position: original, guide: null };
  let position = original;
  let guide = null;
  let distance = Infinity;
  for (const target of targets) {
    for (const offset of offsets) {
      const candidate = target - offset;
      if (candidate < min || candidate > max) continue;
      const gap = Math.abs(candidate - original);
      if (gap <= threshold && gap < distance) {
        distance = gap;
        position = candidate;
        guide = target;
      }
    }
  }
  return { position, guide };
}

function cardGeometry(element, stageRect, scale) {
  const rect = element.getBoundingClientRect();
  return {
    x: (rect.left - stageRect.left) / scale,
    y: (rect.top - stageRect.top) / scale,
    width: rect.width / scale,
    height: rect.height / scale,
  };
}

function alignmentTargets(stageHeight, peers) {
  const inset = 34; // Same gutter as the initial card layout.
  const x = [0, inset, CANVAS_WIDTH / 2, CANVAS_WIDTH - inset, CANVAS_WIDTH];
  const y = [0, inset, stageHeight / 2, stageHeight - inset, stageHeight];
  for (const peer of peers) {
    x.push(peer.x, peer.x + peer.width / 2, peer.x + peer.width);
    y.push(peer.y, peer.y + peer.height / 2, peer.y + peer.height);
  }
  return { x, y };
}

function setGuides(stage, scale, x, y) {
  if (x == null) stage.style.removeProperty('--canvas-guide-x');
  else stage.style.setProperty('--canvas-guide-x', `${Math.round(x * scale)}px`);
  if (y == null) stage.style.removeProperty('--canvas-guide-y');
  else stage.style.setProperty('--canvas-guide-y', `${Math.round(y * scale)}px`);
  stage.toggleAttribute('data-canvas-guides', x != null || y != null);
}

function releaseGesture(interaction) {
  interaction.listeners.abort();
  setGuides(interaction.stage, 1, null, null);
  if (interaction.captureTarget.hasPointerCapture(interaction.pointerId)) {
    interaction.captureTarget.releasePointerCapture(interaction.pointerId);
  }
}

export default function FeatureDetailCanvasCard({ card, selected = false, snapEnabled = true, onSelect, onCommit, onClickText, children, label }) {
  const initialPosition = cleanPosition(card.position);
  const [preview, setPreview] = useState(initialPosition);
  const [dragging, setDragging] = useState(false);
  const previewRef = useRef(initialPosition);
  const interactionRef = useRef(null);

  useEffect(() => {
    if (!interactionRef.current) {
      const next = cleanPosition(card.position);
      previewRef.current = next;
      setPreview(next);
    }
  }, [card.position?.x, card.position?.y, card.position?.width, card.position?.z]);

  const finish = (commit) => {
    const interaction = interactionRef.current;
    if (!interaction) return;
    interactionRef.current = null;
    setDragging(false);
    releaseGesture(interaction);
    const { start } = interaction;
    const next = previewRef.current;
    if (commit && (next.x !== start.x || next.y !== start.y || next.width !== start.width)) {
      onCommit?.(card, next);
    } else {
      previewRef.current = cleanPosition(card.position);
      setPreview(previewRef.current);
    }
  };

  useEffect(() => () => {
    const interaction = interactionRef.current;
    interactionRef.current = null;
    if (interaction) releaseGesture(interaction);
  }, []);

  const begin = (event, mode, textBody = false) => {
    if (event.button !== 0 || !event.isPrimary || interactionRef.current) return;
    const root = event.currentTarget.closest('[data-canvas-card]');
    const stage = root?.closest('.feature-detail-canvas');
    const stageRect = stage?.getBoundingClientRect();
    if (!root || !stage || !stageRect?.width) return;
    event.preventDefault();
    event.stopPropagation();
    root.focus({ preventScroll: true });
    root.setPointerCapture(event.pointerId);
    const scale = stageRect.width / CANVAS_WIDTH;
    const geometry = cardGeometry(root, stageRect, scale);
    const peers = Array.from(stage.querySelectorAll('[data-canvas-card]'))
      .filter((element) => element !== root)
      .map((element) => cardGeometry(element, stageRect, scale));
    const listeners = new AbortController();
    interactionRef.current = {
      listeners,
      textBody,
      mode,
      captureTarget: root,
      pointerId: event.pointerId,
      stage,
      clientX: event.clientX,
      clientY: event.clientY,
      startPointerX: (event.clientX - stageRect.left) / scale,
      startPointerY: (event.clientY - stageRect.top) / scale,
      start: previewRef.current,
      height: geometry.height,
      photoHeight: (root.querySelector('.feature-detail-canvas-photo')?.getBoundingClientRect().height || 0) / scale,
      targets: alignmentTargets(stageRect.height / scale, peers),
    };
    // Pointer capture can be lost before release. Keep tracking this pointer
    // on the window so a change of event target cannot discard the drag.
    const options = { capture: true, signal: listeners.signal };
    window.addEventListener('pointermove', (pointer) => {
      if (pointer.pointerId !== event.pointerId) return;
      if (pointer.buttons === 0 && pointer.pointerType !== 'touch') finish(true);
      else updateFromPointer(pointer);
    }, options);
    window.addEventListener('pointerup', (pointer) => endPointer(pointer, true), options);
    window.addEventListener('pointercancel', (pointer) => endPointer(pointer, false), options);
    window.addEventListener('blur', () => finish(true), { signal: listeners.signal });
    onSelect?.(card);
  };

  const beginPhotoDrag = (event) => {
    if (card.block.type === 'divider') { begin(event, 'move'); return; }
    if (card.block.type !== 'images' || !(event.target instanceof Element)) return;
    if (!event.target.closest('.feature-detail-canvas-photo')) return;
    begin(event, 'move');
  };

  const updateFromPointer = (event) => {
    const interaction = interactionRef.current;
    if (!interaction || interaction.pointerId !== event.pointerId) return;
    event.preventDefault();
    const stageRect = interaction.stage.getBoundingClientRect();
    const scale = stageRect.width / CANVAS_WIDTH;
    const pointerX = (event.clientX - stageRect.left) / scale;
    const pointerY = (event.clientY - stageRect.top) / scale;
    const dx = pointerX - interaction.startPointerX;
    const dy = pointerY - interaction.startPointerY;
    if (!interaction.moved && Math.hypot(event.clientX - interaction.clientX, event.clientY - interaction.clientY) < 4) return;
    if (!interaction.moved) {
      interaction.moved = true;
      if (event.type === 'pointermove') setDragging(true);
    }
    const threshold = snapEnabled && !event.altKey ? SNAP_DISTANCE_PX / scale : -1;
    const { start, targets, height } = interaction;
    const right = start.x + start.width;
    let next;
    let guideX;
    let guideY = null;

    if (interaction.mode === 'move') {
      const horizontal = snapAxis(start.x + dx, [0, start.width / 2, start.width], targets.x, threshold, 0, CANVAS_WIDTH - start.width);
      const vertical = snapAxis(start.y + dy, [0, height / 2, height], targets.y, threshold, 0, MAX_Y);
      guideX = horizontal.guide;
      guideY = vertical.guide;
      next = { ...start, x: horizontal.position, y: vertical.position };
    } else if (interaction.mode === 'resize-left') {
      const left = snapAxis(start.x + dx, [0], targets.x, threshold, 0, right - MIN_WIDTH);
      guideX = left.guide;
      const x = Math.round(left.position);
      next = { ...start, x, width: right - x };
    } else {
      const delta = interaction.mode === 'resize-bottom'
        ? dy * start.width / Math.max(interaction.photoHeight, 1)
        : dx;
      const edge = snapAxis(right + delta, [0], targets.x, threshold, start.x + MIN_WIDTH, CANVAS_WIDTH);
      guideX = edge.guide;
      next = { ...start, width: edge.position - start.x };
    }
    previewRef.current = cleanPosition(next);
    setPreview(previewRef.current);
    if (event.type === 'pointerup') return;
    setGuides(interaction.stage, scale, guideX, guideY);
    const panel = interaction.stage.closest('.feature-detail-word-panel');
    const panelRect = panel?.getBoundingClientRect();
    if (panelRect && event.clientY > panelRect.bottom - 30) panel.scrollBy(0, 16);
    else if (panelRect && event.clientY < panelRect.top + 30) panel.scrollBy(0, -16);
  };

  const endPointer = (event, commit) => {
    const interaction = interactionRef.current;
    if (interaction?.pointerId !== event.pointerId) return;
    // A fast release can arrive past the last move sample, or before any move.
    if (commit) updateFromPointer(event);
    finish(commit);
    if (commit && interaction.textBody && !interaction.moved) onClickText?.(event.clientX, event.clientY);
  };

  const nudge = (event) => {
    if (interactionRef.current && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finish(false);
      return;
    }
    if (interactionRef.current || event.target !== event.currentTarget || event.ctrlKey || event.metaKey) return;
    const horizontal = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    const vertical = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if ((!horizontal && !vertical) || (event.altKey && !horizontal)) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? 10 : 1;
    const start = previewRef.current;
    const next = cleanPosition(event.altKey
      ? { ...start, width: clamp(start.width + horizontal * step, MIN_WIDTH, CANVAS_WIDTH - start.x) }
      : { ...start, x: start.x + horizontal * step, y: start.y + vertical * step });
    if (next.x === start.x && next.y === start.y && next.width === start.width) return;
    previewRef.current = next;
    setPreview(next);
    onCommit?.(card, next);
  };

  const isText = card.block.type === 'text';
  const resizeEdges = ['left', 'right', 'bottom'].map((edge) => <span key={edge}
    className={`feature-detail-edge image-edge edge-${edge}`} data-canvas-resize-edge={edge} aria-hidden="true"
    onPointerDown={(event) => begin(event, `resize-${edge}`)} />);

  return <div className={`feature-detail-canvas-card is-${card.block.type}${selected ? ' is-selected' : ''}${dragging ? ' is-dragging' : ''}`}
    data-canvas-card={card.key} style={featureDetailCanvasCardStyle(preview)} tabIndex={0} role="group" aria-label={label}
    aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Alt+ArrowLeft Alt+ArrowRight"
    onFocus={() => onSelect?.(card)} onPointerDown={beginPhotoDrag}
    onPointerDownCapture={(event) => {
      const editor = isText && event.target.closest('[data-text-editor]');
      if (editor && document.activeElement !== editor) begin(event, 'move', true);
    }}
    onKeyDown={nudge}>
    {card.block.type === 'images' ? children(resizeEdges) : children}
    {card.block.type !== 'images' ? <>
      {EDGES.map((edge) => <span key={edge} className={`feature-detail-edge text-edge edge-${edge}`}
        data-canvas-drag-edge={edge} aria-hidden="true" onPointerDown={(event) => begin(event, 'move')} />)}
      <span className="feature-detail-edge feature-detail-canvas-text-resize" data-canvas-text-resize
        aria-hidden="true" onPointerDown={(event) => begin(event, 'resize-right')} />
    </> : null}
  </div>;
}
