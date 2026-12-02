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
  return blocks.some((block) => block.type === 'text' ? Boolean(block.canvas) : block.images.some((image) => image.canvas));
}

export function featureDetailCanvasCardStyle({ x, y, width, z }) {
  return { marginInlineStart: `${x / 10}cqw`, marginBlockStart: `${y / 10}cqw`, width: `${width / 10}cqw`, '--canvas-card-layer': z || 0 };
}

export function getFeatureDetailCanvasCards(blocks, photoRatios) {
  const rows = blocks.map((block) => block.type === 'text'
    ? [{ key: block.id, block, content: block }]
    : block.images.map((content, imageIndex) => ({ key: `${block.id}:${imageIndex}`, block, content, imageIndex })));

  const cardHeight = ({ content, block, key }, width) => {
    if (block.type === 'text') {
      const charsPerLine = Math.max(1, Math.floor((width - 34) / 34));
      const lines = content.text.split('\n').reduce((count, line) => count + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
      return 34 + 49 * lines;
    }
    const imageHeight = Math.min(950, width * (photoRatios?.get(key) || 0.75));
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
      const availableWidth = row.length === 2 ? 440 : photo ? 800 : card.content.text.length <= 36 ? 640 : 932;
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
