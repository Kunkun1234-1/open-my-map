import { strFromU8, unzipSync } from 'fflate';
import { detailFontSizes } from '../../../shared/feature-details.js';

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' };
const MAX_BYTES = 32 * 1024 * 1024;

function xml(bytes) {
  const doc = new DOMParser().parseFromString(strFromU8(bytes), 'application/xml');
  if (doc.querySelector('parsererror') || doc.doctype) throw new Error('Invalid Word XML');
  return doc;
}

function value(node, tag) {
  return node?.getElementsByTagNameNS(WORD, tag)[0]?.getAttributeNS(WORD, 'val');
}

function enabled(node, tag) {
  const flag = node?.getElementsByTagNameNS(WORD, tag)[0];
  return !!flag && !['false', 'off', '0', 'none'].includes(flag.getAttributeNS(WORD, 'val'));
}

export async function readWordDocument(file, lang, maxBlocks) {
  const message = (zh, en) => lang === 'en' ? en : zh;
  if (!/\.docx$/i.test(file.name)) throw new Error(message('请选择 .docx 文件；旧版 .doc 请先另存为 .docx。', 'Choose a .docx file. Save older .doc files as .docx first.'));
  if (file.size > MAX_BYTES) throw new Error(message('Word 文档不能超过 32 MB。', 'Word documents must be 32 MB or smaller.'));
  let total = 0;
  const parts = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter(entry) {
    if (!/^(word\/document\.xml|word\/_rels\/document\.xml\.rels|word\/media\/[^/]+)$/.test(entry.name)) return false;
    total += entry.originalSize;
    if (total > MAX_BYTES) throw new Error(message('文档展开后超过 32 MB。', 'The uncompressed document exceeds 32 MB.'));
    return true;
  } });
  if (!parts['word/document.xml']) throw new Error(message('文件没有可读取的 Word 正文。', 'No Word document body was found.'));
  const doc = xml(parts['word/document.xml']);
  const relationships = new Map();
  if (parts['word/_rels/document.xml.rels']) {
    for (const rel of xml(parts['word/_rels/document.xml.rels']).getElementsByTagNameNS('*', 'Relationship')) {
      if (rel.getAttribute('TargetMode') !== 'External' && rel.getAttribute('Type')?.endsWith('/image')) {
        const target = rel.getAttribute('Target') || '';
        relationships.set(rel.getAttribute('Id'), target.startsWith('/') ? target.slice(1) : 'word/' + target.replace(/^\.\//, ''));
      }
    }
  }
  const entries = [];
  const files = new Map();
  const batch = crypto.randomUUID();
  const add = (entry) => {
    if (entries.length >= maxBlocks) throw new Error(message('当前要素没有足够的内容块空间，请分篇导入。', 'The feature has too few available blocks. Split the document first.'));
    entries.push(entry);
  };
  const body = doc.getElementsByTagNameNS(WORD, 'body')[0];
  for (const paragraph of body?.getElementsByTagNameNS(WORD, 'p') || []) {
    const props = paragraph.getElementsByTagNameNS(WORD, 'pPr')[0];
    const align = value(props, 'jc');
    const format = ['left','center','right'].includes(align) ? { align } : {};
    const heading = /^heading\s*([1-6])$/i.exec(value(props, 'pStyle') || '');
    if (heading) format.size = Number(heading[1]) === 1 ? 24 : 18;
    let runs = [];
    const flush = () => {
      const text = runs.map(run => run.text).join('');
      if (text.trim()) {
        if (text.length > 20000 || runs.length > 1000) throw new Error(message('单段内容过长，请拆分段落再导入。', 'Split long paragraphs before importing.'));
        add({ type: 'text', text, runs, ...format });
      }
      runs = [];
    };
    for (const run of paragraph.getElementsByTagNameNS(WORD, 'r')) {
      const style = run.getElementsByTagNameNS(WORD, 'rPr')[0];
      const flags = { bold: enabled(style, 'b'), italic: enabled(style, 'i'), underline: enabled(style, 'u') };
      if (!runs.length) {
        const halfPoints = Number(value(style, 'sz'));
        if (halfPoints > 0) format.size = detailFontSizes.reduce((a, b) => Math.abs(b - halfPoints * 2 / 3) < Math.abs(a - halfPoints * 2 / 3) ? b : a);
      }
      for (const child of run.children) {
        if (child.localName === 'drawing') {
          flush();
          for (const blip of child.getElementsByTagNameNS(DRAWING, 'blip')) {
            const path = relationships.get(blip.getAttributeNS(REL, 'embed'));
            const extension = path?.split('.').pop().toLowerCase();
            if (!path || !parts[path] || !mime[extension]) throw new Error(message('文档含外链或不支持的图片，请先在 Word 中将其嵌入为 PNG 或 JPEG。', 'Embed linked or unsupported images as PNG or JPEG in Word first.'));
            if (!files.has(path)) files.set(path, new File([parts[path]], `word-${batch}-${files.size + 1}.${extension}`, { type: mime[extension] }));
            add({ type: 'image', file: files.get(path) });
          }
        } else if (['t','tab','br','cr'].includes(child.localName)) {
          runs.push({ text: child.localName === 't' ? child.textContent : child.localName === 'tab' ? '\t' : '\n', ...flags });
        }
      }
    }
    flush();
  }
  if (!entries.length) throw new Error(message('文档没有可导入的段落或图片。', 'No paragraphs or images to import.'));
  return { entries, files: [...files.values()] };
}
