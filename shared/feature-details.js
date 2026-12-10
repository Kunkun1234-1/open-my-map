export function getFeatureDetailBlocks(feature) {
  if (Array.isArray(feature.detail_blocks)) return feature.detail_blocks;
  const blocks = [];
  if (feature.description?.trim()) {
    blocks.push({ id: 'legacy-description', type: 'text', text: feature.description });
  }
  for (const attachment of feature.attachments ?? []) {
    if (attachment.kind === 'image') {
      blocks.push({
        id: `attachment-${attachment.id}`,
        type: 'images',
        images: [{ attachmentId: attachment.id, caption: '' }],
      });
    }
  }
  return blocks;
}

export function readFeatureDetailCanvasPosition(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { x, y, width, z } = value;
  if (![x, y, width].every(Number.isInteger)
    || x < 0 || y < 0 || y > 100000 || width < 140 || x + width > 1000
    || (Object.hasOwn(value, 'z') && (!Number.isInteger(z) || z < 0 || z > 1000000))) return null;
  return { x, y, width, ...(z ? { z } : {}) };
}

export function hasFeatureDetailCanvas(blocks) {
  return blocks.some((block) => block.type !== 'images' ? Boolean(block.canvas) : block.images.some((image) => image.canvas));
}

export function featureDetailCanvasCardStyle({ x, y, width, z }) {
  return { marginInlineStart: `${x / 10}cqw`, marginBlockStart: `${y / 10}cqw`, width: `${width / 10}cqw`, '--canvas-card-layer': z || 0 };
}

export const detailFontSizes = [10, 11.5, 12, 14, 16, 18, 20, 21, 24, 28, 32, 36, 48, 60, 72];
const baseFontSize = 14;
const legacyTextScale = { small: 0.82, body: 1, heading: 1.5 };
const imageRatio = { square: 1, landscape: 4 / 3, portrait: 3 / 4 };

const fontStacks = { sans: 'system-ui, sans-serif', serif: 'var(--paper-serif)', mono: 'var(--paper-mono)' };
export const detailTextOptions = {
  size: [...detailFontSizes, ...Object.keys(legacyTextScale)], align: ['left', 'center', 'right'],
  font: Object.keys(fontStacks), lineHeight: [1.2, 1.4, 1.6, 1.8, 2, 2.4], lineWidth: [50, 65, 80, 100],
};
export function detailParagraphFormat(block) {
  const fields = [...Object.keys(detailTextOptions), 'color', 'background'];
  return Object.fromEntries(fields.filter((field) => block[field] != null).map((field) => [field, block[field]]));
}
export const detailImageOptions = { aspect: ['original', ...Object.keys(imageRatio)], fit: ['cover', 'contain'] };

function textScale(size) {
  return typeof size === 'number' ? size / baseFontSize : legacyTextScale[size] ?? 1;
}

export function featureDetailFontSize(size) {
  return Math.round(baseFontSize * textScale(size) * 10) / 10;
}

export function featureDetailTextStyle(block) {
  const scale = textScale(block.size);
  return {
    ...(block.font ? { fontFamily: fontStacks[block.font] } : {}),
    ...(block.color ? { color: block.color } : {}),
    ...(block.background ? { backgroundColor: block.background } : {}),
    ...(block.lineHeight ? { lineHeight: block.lineHeight } : {}),
    ...(block.lineWidth ? { width: `${block.lineWidth}%`, marginInline: 'auto' } : {}),
    ...(scale !== 1 ? { fontSize: `calc(var(--detail-body-size, 14px) * ${scale})` } : {}),
    ...(detailTextOptions.align.includes(block.align) ? { textAlign: block.align } : {}),
  };
}

export function featureDetailImageStyle(image) {
  const ratio = imageRatio[image.aspect];
  // Omitting the aspect preserves the original layout of existing paired photos.
  if (image.aspect === 'original') return { aspectRatio: 'auto', objectFit: 'contain' };
  if (!ratio) return {};
  return { aspectRatio: String(ratio), objectFit: image.fit === 'contain' ? 'contain' : 'cover', maxHeight: 'none' };
}

export function getFeatureDetailCanvasCards(blocks, photoRatios) {
  const rows = blocks.map((block) => block.type !== 'images'
    ? [{ key: block.id, block, content: block }]
    : block.images.map((content, imageIndex) => ({ key: `${block.id}:${imageIndex}`, block, content, imageIndex })));

  const cardHeight = ({ content, block, key }, width) => {
    if (block.type === 'divider') return 24;
    if (block.type === 'text') {
      const scale = textScale(content.size);
      const charsPerLine = Math.max(1, Math.floor((width * (content.lineWidth ?? 100) / 100 - 34) / (34 * scale)));
      const lines = content.text.split('\n').reduce((count, line) => count + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
      return 34 + 49 * scale * lines * (content.lineHeight ?? 1.4) / 1.4;
    }
    const ratio = imageRatio[content.aspect];
    const imageHeight = ratio ? width / ratio : Math.min(950, width * (photoRatios?.get(key) || 0.75));
    const captionHeight = content.caption ? 27 * Math.ceil(content.caption.length / Math.max(1, Math.floor(width / 27))) + 12 : 0;
    return imageHeight + captionHeight;
  };
  let nextY = rows.flat().reduce((bottom, card) => {
    const position = readFeatureDetailCanvasPosition(card.content.canvas);
    return position ? Math.max(bottom, position.y + cardHeight(card, position.width) + 38) : bottom;
  }, 34);
  return rows.flatMap((row) => {
    let rowBottom = nextY;
    const cards = row.map((card, index) => {
      const savedPosition = readFeatureDetailCanvasPosition(card.content.canvas);
      if (savedPosition) return { ...card, position: savedPosition };
      const photo = card.block.type === 'images';
      const availableWidth = row.length === 2 ? 440 : photo ? 800 : card.block.type === 'text' && card.content.text.length <= 36 ? 640 : 932;
      const width = photo ? Math.max(140, Math.round(availableWidth * (card.content.width ?? 100) / 100)) : availableWidth;
      const slotStart = row.length === 2 ? 34 + index * 492 : (1000 - availableWidth) / 2;
      const y = Math.min(100000, Math.ceil(nextY));
      rowBottom = Math.max(rowBottom, y + cardHeight(card, width) + 38);
      return { ...card, position: { x: Math.round(slotStart + (availableWidth - width) / 2), y, width } };
    });
    nextY = rowBottom;
    return cards;
  });
}

export function getFeatureDetailPhotos(feature) {
  const blocks = getFeatureDetailBlocks(feature);
  const attachments = new Map((feature.attachments ?? []).map((item) => [Number(item.id), item]));
  const cards = getFeatureDetailCanvasCards(blocks).filter((card) => card.block.type === 'images');
  if (hasFeatureDetailCanvas(blocks)) {
    cards.sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
  }
  return cards.flatMap(({ key, block, content, imageIndex }) => {
    const attachment = attachments.get(Number(content.attachmentId));
    return attachment?.kind === 'image'
      ? [{ ...attachment, placementKey: key, blockId: block.id, imageIndex, imageFormat: content }] : [];
  });
}

export function removeDetailCard(blocks, blockId, imageIndex) {
  return blocks.flatMap((block) => {
    if (block.id !== blockId) return [block];
    if (block.type === 'text' || imageIndex == null) return [];
    const images = block.images.filter((_, index) => index !== imageIndex);
    return images.length ? [{ ...block, images }] : [];
  });
}
