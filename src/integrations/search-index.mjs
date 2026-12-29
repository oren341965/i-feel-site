import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ENTITY_MAP = {
  amp: '&', apos: "'", gt: '>', hellip: '…', laquo: '«', ldquo: '“', lsquo: '‘',
  lt: '<', mdash: '—', nbsp: ' ', ndash: '–', quot: '"', raquo: '»', rdquo: '”', rsquo: '’',
};

function decodeEntities(value) {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (entity, code) => {
    if (code[0] === '#') {
      const hex = code[1]?.toLowerCase() === 'x';
      const number = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
      return number >= 0 && number <= 0x10ffff ? String.fromCodePoint(number) : entity;
    }
    return ENTITY_MAP[code.toLowerCase()] ?? entity;
  });
}

function toPlainText(html) {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?\s*>/gi, ' ')
      .replace(/<\/(p|div|section|article|li|h[1-6]|tr|details|summary)>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  ).replace(/\s+/g, ' ').trim();
}

function getTag(html, tagName) {
  return html.match(new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i'))?.[1] ?? '';
}

function getMetaContent(html, name) {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const nameMatch = tag.match(/\bname\s*=\s*["']([^"']+)["']/i);
    if (nameMatch?.[1].toLowerCase() !== name.toLowerCase()) continue;
    return tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1] ?? '';
  }
  return '';
}

function routeFromFile(relativeFile) {
  const normalized = relativeFile.split(path.sep).join('/');
  if (normalized === 'index.html') return '/';
  if (normalized.endsWith('/index.html')) return `/${normalized.slice(0, -'index.html'.length)}`;
  return `/${normalized}`;
}

async function findHtmlFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await findHtmlFiles(target)));
    else if (entry.isFile() && entry.name.endsWith('.html')) files.push(target);
  }
  return files;
}

function pdfLinks(html) {
  return [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].flatMap(([, attributes, content]) => {
    const href = decodeEntities(attributes.match(/\shref\s*=\s*["']([^"']+)["']/i)?.[1] ?? '');
    const url = href.replace(/^https:\/\/(?:www\.)?i-feel\.co\.il(?=\/)/i, '').split(/[?#]/, 1)[0];
    if (!/^\/(?:assets\/(?:catalogs|siemens-bms)|gp9\/assets)\/[\w.-]+\.pdf$/i.test(url)) return [];
    return [{ url, label: toPlainText(content) }];
  });
}

function getProductData(html) {
  const identifiers = new Set();
  const images = new Set();
  let sku = '', brand = '';
  for (const [, content] of html.matchAll(/<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let schema;
    try { schema = JSON.parse(content); } catch { continue; }
    for (const node of [schema?.['@graph'] ?? schema].flat()) {
      if (![node?.['@type']].flat().includes('Product')) continue;
      for (const value of [node.sku, node.mpn, node.model, node.alternateName].flat()) {
        if (typeof value === 'string' && value.trim()) identifiers.add(value.trim());
      }
      if (!sku && typeof node.sku === 'string') sku = node.sku;
      if (!brand) brand = typeof node.brand === 'string' ? node.brand : typeof node.brand?.name === 'string' ? node.brand.name : '';
      for (const value of [node.image].flat()) {
        const candidate = typeof value === 'string' ? value : value?.contentUrl ?? value?.url;
        if (typeof candidate === 'string') images.add(candidate);
      }
    }
  }
  return { identifiers: [...identifiers].join(' · '), images: [...images], sku, brand };
}

async function localImage(outputDirectory, value) {
  const imagePath = decodeEntities(value ?? '').replace(/^https:\/\/(?:www\.)?i-feel\.co\.il(?=\/)/i, '');
  if (!/^\/[\w./-]+\.(?:webp|png|jpe?g|avif)$/i.test(imagePath) || imagePath.includes('..') || imagePath.startsWith('//')) return undefined;
  const asset = await stat(path.join(outputDirectory, imagePath.slice(1))).catch(() => null);
  return asset?.isFile() ? imagePath : undefined;
}

// Extract searchable text only from already-public, linked catalog PDFs.
// Bound memory, page count and text size; scanned or malformed PDFs retain metadata.
async function extractPdfText(filename, size) {
  if (size > 30 * 1024 * 1024 || size < 32) return '';
  let task;
  try {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    task = getDocument({ data: new Uint8Array(await readFile(filename)), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0 });
    const pdf = await task.promise;
    let body = '';
    for (let number = 1; number <= Math.min(pdf.numPages, 100) && body.length < 60000; number++) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      body += ' ' + content.items.map(item => typeof item.str === 'string' ? item.str : '').join(' ');
      page.cleanup();
    }
    return body.replace(/\s+/g, ' ').trim().slice(0, 60000);
  } catch {
    return '';
  } finally {
    if (task) await task.destroy().catch(() => {});
  }
}

export async function buildSearchIndex(outputDirectory) {
  const files = await findHtmlFiles(outputDirectory);
  const records = [];
  const documents = new Map();
  for (const file of files) {
    const html = await readFile(file, 'utf8');
    const relativeFile = path.relative(outputDirectory, file);
    const url = routeFromFile(relativeFile);
    const robots = getMetaContent(html, 'robots').toLowerCase();
    if (url === '/search/' || robots.includes('noindex')) continue;

    const mainStart = html.search(/<main\b[^>]*>/i);
    const mainEnd = html.toLowerCase().lastIndexOf('</main>');
    const mainHtml = mainStart >= 0 && mainEnd > mainStart ? html.slice(mainStart, mainEnd) : getTag(html, 'body');
    const browserTitle = toPlainText(getTag(html, 'title'));
    const pageTitle = toPlainText(getTag(mainHtml, 'h1')) || browserTitle;
    const description = toPlainText(getMetaContent(html, 'description'));
    const headings = [...mainHtml.matchAll(/<h[2-4]\b[^>]*>([\s\S]*?)<\/h[2-4]>/gi)]
      .map((match) => toPlainText(match[1]))
      .filter(Boolean)
      .join(' · ');
    const body = toPlainText(mainHtml).slice(0, 24000);
    if (!pageTitle || body.length < 20) continue;
    const { identifiers, images, sku, brand } = getProductData(html);
    const imageTag = (html.match(/<meta\b[^>]*>/gi) ?? []).find((tag) => /\bproperty\s*=\s*["']og:image["']/i.test(tag));
    const ogValue = imageTag?.match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1] ?? '';
    let image;
    // Never present a generated social graphic as a photograph of equipment.
    const isEquipment = Boolean(sku) || /^\/equipment\/[^/]+\/$/.test(url);
    const skuImages = /^[a-z0-9.-]+$/i.test(sku) ? ['jpg', 'png', 'webp'].map(ext => '/assets/siemens-knx/images/' + sku + '.' + ext) : [];
    // Explicit model-to-photo associations already documented in the public guides.
    const documentedProductImages = {
      '5WG1554-1DB31': '/assets/knx-dimmers/siemens-n554d31.jpg',
      '5WG1258-2EB22': '/assets/knx-detectors/siemens-up-258-knx-presence-detector.jpg',
    };
    for (const candidate of [...images, ...skuImages, documentedProductImages[sku.toUpperCase()], ...(!isEquipment ? [ogValue] : [])]) {
      image = await localImage(outputDirectory, candidate);
      if (image) break;
    }
    records.push({ url, title: pageTitle.slice(0, 180), description, headings, body, ...(identifiers && { identifiers }), ...(sku && { sku }), ...(brand && { brand }), ...(image && { image }) });

    for (const { url: pdfUrl, label } of pdfLinks(mainHtml)) {
      if (documents.has(pdfUrl)) continue;
      const title = label.length > 5 ? `${pageTitle} · ${label}` : pageTitle;
      documents.set(pdfUrl, { url: pdfUrl, title: title.slice(0, 180), description, headings: '', body: '', type: 'pdf' });
    }
    if (url !== '/catalogs/') continue;
    for (const [card] of mainHtml.matchAll(/<article\b[^>]*>[\s\S]*?<\/article>/gi)) {
      const title = toPlainText(getTag(card, 'h3'));
      if (!title) continue;
      const description = [...card.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
        .map(([, content]) => toPlainText(content)).join(' ');
      for (const { url: pdfUrl } of pdfLinks(card)) {
        documents.set(pdfUrl, { url: pdfUrl, title, description, headings: '', body: '', type: 'pdf' });
      }
    }
  }

  // Sequential extraction avoids loading multiple large PDFs simultaneously.
  for (const record of documents.values()) {
    const filename = path.join(outputDirectory, record.url.slice(1));
    const file = await stat(filename).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (!file?.isFile()) continue;
    const body = await extractPdfText(filename, file.size);
    records.push({ ...record, body });
  }
  records.sort((left, right) => left.url.localeCompare(right.url, 'he'));
  await writeFile(path.join(outputDirectory, 'search-index.json'), JSON.stringify(records), 'utf8');
  return records.length;
}

export default function searchIndex() {
  return {
    name: 'ifeel-search-index',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const count = await buildSearchIndex(fileURLToPath(dir));
        logger.info(`Indexed ${count} pages and documents for site search.`);
      },
    },
  };
}
