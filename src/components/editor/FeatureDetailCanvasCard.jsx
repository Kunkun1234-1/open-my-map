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

function nearestSnap(value, targets, threshold) {
  let winner = null;
  for (const target of targets) {
    const distance = Math.abs(target.value - value);
    if (distance <= threshold && (!winner || distance < winner.distance)) {
      winner = { ...target, distance };
    }
  }
  return winner;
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
  const x = [
    { value: 0, guide: 0 },
    { value: CANVAS_WIDTH / 2, guide: CANVAS_WIDTH / 2 },
    { value: CANVAS_WIDTH, guide: CANVAS_WIDTH },
  ];
  const y = [
    { value: 0, guide: 0 },
    { value: stageHeight / 2, guide: stageHeight / 2 },
    { value: stageHeight, guide: stageHeight },
  ];
  for (const peer of peers) {
    x.push(
      { value: peer.x, guide: peer.x },
      { value: peer.x + peer.width / 2, guide: peer.x + peer.width / 2 },
      { value: peer.x + peer.width, guide: peer.x + peer.width },
    );
    y.push(
      { value: peer.y, guide: peer.y },
      { value: peer.y + peer.height / 2, guide: peer.y + peer.height / 2 },
      { value: peer.y + peer.height, guide: peer.y + peer.height },
    );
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

export default function FeatureDetailCanvasCard({ card, selected = false, onSelect, onCommit, children, label }) {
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

  const begin = (event, mode) => {
    if (event.button !== 0) return;
    const root = event.currentTarget.closest('[data-canvas-card]');
    const stage = root?.closest('.feature-detail-canvas');
    const stageRect = stage?.getBoundingClientRect();
    if (!root || !stage || !stageRect?.width) return;
    event.preventDefault();
    event.stopPropagation();
    root.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    const scale = stageRect.width / CANVAS_WIDTH;
    const geometry = cardGeometry(root, stageRect, scale);
    const peers = Array.from(stage.querySelectorAll('[data-canvas-card]'))
      .filter((element) => element !== root)
      .map((element) => cardGeometry(element, stageRect, scale));
    interactionRef.current = {
      mode,
      pointerId: event.pointerId,
      stage,
      startPointerX: (event.clientX - stageRect.left) / scale,
      startPointerY: (event.clientY - stageRect.top) / scale,
      grabX: (event.clientX - stageRect.left) / scale - previewRef.current.x,
      grabY: (event.clientY - stageRect.top) / scale - previewRef.current.y,
      start: previewRef.current,
      height: geometry.height,
      photoHeight: (root.querySelector('.feature-detail-canvas-photo')?.getBoundingClientRect().height || 0) / scale,
      targets: alignmentTargets(stageRect.height / scale, peers),
    };
    onSelect?.(card);
  };

  const beginPhotoDrag = (event) => {
    if (card.block.type !== 'images' || !(event.target instanceof Element)) return;
    if (!event.target.closest('.feature-detail-canvas-photo')) return;
    begin(event, 'move');
  };

  const move = (event) => {
    const interaction = interactionRef.current;
    if (!interaction || interaction.pointerId !== event.pointerId) return;
    event.preventDefault();
    const stageRect = interaction.stage.getBoundingClientRect();
    const scale = stageRect.width / CANVAS_WIDTH;
    const pointerX = (event.clientX - stageRect.left) / scale;
    const pointerY = (event.clientY - stageRect.top) / scale;
    const dx = pointerX - interaction.startPointerX;
    const dy = pointerY - interaction.startPointerY;
    if (!interaction.moved && Math.hypot(dx, dy) * scale < 4) return;
    if (!interaction.moved) {
      interaction.moved = true;
      setDragging(true);
    }
    const threshold = SNAP_DISTANCE_PX / scale;
    let next = { ...interaction.start };
    let guideX = null;
    let guideY = null;

    if (interaction.mode === 'move') {
      let x = clamp(pointerX - interaction.grabX, 0, CANVAS_WIDTH - interaction.start.width);
      let y = clamp(pointerY - interaction.grabY, 0, MAX_Y);
      const left = nearestSnap(x, interaction.targets.x, threshold);
      const center = nearestSnap(x + interaction.start.width / 2, interaction.targets.x, threshold);
      const right = nearestSnap(x + interaction.start.width, interaction.targets.x, threshold);
      const horizontal = [left && { ...left, offset: 0 }, center && { ...center, offset: interaction.start.width / 2 }, right && { ...right, offset: interaction.start.width }]
        .filter(Boolean).sort((a, b) => a.distance - b.distance)[0];
      const top = nearestSnap(y, interaction.targets.y, threshold);
      const middle = nearestSnap(y + interaction.height / 2, interaction.targets.y, threshold);
      const bottom = nearestSnap(y + interaction.height, interaction.targets.y, threshold);
      const vertical = [top && { ...top, offset: 0 }, middle && { ...middle, offset: interaction.height / 2 }, bottom && { ...bottom, offset: interaction.height }]
        .filter(Boolean).sort((a, b) => a.distance - b.distance)[0];
      if (horizontal) { x = horizontal.value - horizontal.offset; guideX = horizontal.guide; }
      if (vertical) { y = vertical.value - vertical.offset; guideY = vertical.guide; }
      next = { ...next, x: Math.round(x), y: Math.round(y) };
    } else if (interaction.mode === 'resize-left') {
      const right = interaction.start.x + interaction.start.width;
      let x = clamp(interaction.start.x + dx, 0, right - MIN_WIDTH);
      const snap = nearestSnap(x, interaction.targets.x, threshold);
      if (snap) { x = snap.value; guideX = snap.guide; }
      x = clamp(x, 0, right - MIN_WIDTH);
      next = { ...next, x: Math.round(x), width: Math.round(right - x) };
    } else {
      let width = interaction.mode === 'resize-bottom'
        ? interaction.start.width + dy * interaction.start.width / Math.max(interaction.photoHeight, 1)
        : interaction.start.width + dx;
      width = clamp(width, MIN_WIDTH, CANVAS_WIDTH - interaction.start.x);
      const right = nearestSnap(interaction.start.x + width, interaction.targets.x, threshold);
      if (right) { width = right.value - interaction.start.x; guideX = right.guide; }
      next = { ...next, width: Math.round(clamp(width, MIN_WIDTH, CANVAS_WIDTH - interaction.start.x)) };
    }
    previewRef.current = cleanPosition(next);
    setPreview(previewRef.current);
    setGuides(interaction.stage, scale, guideX, guideY);
    const panel = interaction.stage.closest('.feature-detail-word-panel');
    const panelRect = panel?.getBoundingClientRect();
    if (panelRect && event.clientY > panelRect.bottom - 30) panel.scrollBy(0, 16);
    else if (panelRect && event.clientY < panelRect.top + 30) panel.scrollBy(0, -16);
  };

  const finish = (event, commit = true) => {
    const interaction = interactionRef.current;
    if (!interaction || interaction.pointerId !== event.pointerId) return;
    interactionRef.current = null;
    setDragging(false);
    setGuides(interaction.stage, interaction.stage.getBoundingClientRect().width / CANVAS_WIDTH, null, null);
    if (commit && interaction.moved) onCommit?.(card, previewRef.current);
    else {
      const next = cleanPosition(card.position);
      previewRef.current = next;
      setPreview(next);
    }
  };

  const nudge = (event) => {
    if (event.target !== event.currentTarget || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const step = event.shiftKey ? 50 : 10;
    const next = cleanPosition({
      ...previewRef.current,
      x: previewRef.current.x + (event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0),
      y: previewRef.current.y + (event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0),
    });
    previewRef.current = next;
    setPreview(next);
    onCommit?.(card, next);
  };

  const isText = card.block.type === 'text';
  const resizeEdges = ['left', 'right', 'bottom'].map((edge) => <span key={edge}
    className={`feature-detail-edge image-edge edge-${edge}`} data-canvas-resize-edge={edge} aria-hidden="true"
    onPointerDown={(event) => begin(event, `resize-${edge}`)} />);

  return <div className={`feature-detail-canvas-card is-${card.block.type}${selected ? ' is-selected' : ''}${dragging ? ' is-dragging' : ''}`}
    data-canvas-card={card.key} style={featureDetailCanvasCardStyle(preview)} tabIndex={0} aria-label={label}
    onFocus={() => onSelect?.(card)} onPointerDown={beginPhotoDrag} onPointerMove={move}
    onPointerUp={(event) => finish(event)} onPointerCancel={(event) => finish(event, false)}
    onLostPointerCapture={(event) => finish(event, false)} onKeyDown={nudge}>
    {isText ? children : children(resizeEdges)}
    {isText ? <>
      {EDGES.map((edge) => <span key={edge} className={`feature-detail-edge text-edge edge-${edge}`}
        data-canvas-drag-edge={edge} aria-hidden="true" onPointerDown={(event) => begin(event, 'move')} />)}
      <span className="feature-detail-edge feature-detail-canvas-text-resize" data-canvas-text-resize
        aria-hidden="true" onPointerDown={(event) => begin(event, 'resize-right')} />
    </> : null}
  </div>;
}
