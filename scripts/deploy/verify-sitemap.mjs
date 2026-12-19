import { DOMParser, onErrorStopParsing } from '@xmldom/xmldom';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const DEFAULT_CONCURRENCY = 8;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_TOTAL_DURATION_MS = 5 * 60_000;
const MAX_TOTAL_REQUESTS = 1_200;
const MAX_SAME_ORIGIN_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const SITEMAP_NAMESPACE = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const MAX_ROBOTS_BYTES = 256 * 1024;
const MAX_SITEMAP_BYTES = 5 * 1024 * 1024;
const MAX_SITEMAP_FILES = 10;
const MAX_SITEMAP_DEPTH = 3;
const MAX_SITEMAP_URLS = 1_000;
const MAX_FAILURE_DETAILS = 20;
const PRE_DEPLOY_DUPLICATE_URLS = new Set([
  'https://i-feel.co.il/siemens-knx-products/',
  'https://i-feel.co.il/siemens-bms-knowledge-center/',
  'https://i-feel.co.il/siemens-desigo-pxc4-pxc5-pxc7-system-specification/',
  'https://i-feel.co.il/siemens-desigo-cc-system-specification/',
]);

function elementChildren(node) {
  return Array.from(node.childNodes || []).filter((child) => child.nodeType === 1);
}

function nodeLocalName(node) {
  return node.localName || String(node.nodeName || '').split(':').pop();
}

export function parseSitemapXml(xml) {
  if (typeof xml !== 'string' || xml.trim() === '') throw new Error('sitemap-empty-response');
  // Sitemap feeds have no need for DTDs or declared entities. Reject them before parsing.
  if (xml.includes('<!DOCTYPE') || xml.includes('<!ENTITY')) {
    throw new Error('sitemap-doctype-or-entity-declaration-not-allowed');
  }

  let document;
  try {
    const parser = new DOMParser({ onError: onErrorStopParsing });
    document = parser.parseFromString(xml, 'application/xml');
  } catch (error) {
    throw new Error(`sitemap-xml-invalid: ${error?.message || String(error)}`);
  }

  if (!document?.documentElement) throw new Error('sitemap-xml-missing-root');
  if (document.doctype) throw new Error('sitemap-doctype-not-allowed');

  const root = document.documentElement;
  if (root.namespaceURI !== SITEMAP_NAMESPACE) {
    throw new Error('sitemap-root-namespace-invalid');
  }

  const rootName = nodeLocalName(root);
  const kind = rootName === 'urlset' ? 'urlset' : rootName === 'sitemapindex' ? 'sitemapindex' : null;
  if (!kind) throw new Error(`sitemap-root-element-invalid: ${rootName}`);

  const entryName = kind === 'urlset' ? 'url' : 'sitemap';
  const entries = elementChildren(root);
  if (entries.length === 0) throw new Error('sitemap-contains-no-entries');

  const urls = [];
  for (const entry of entries) {
    if (entry.namespaceURI !== SITEMAP_NAMESPACE || nodeLocalName(entry) !== entryName) {
      throw new Error(`sitemap-entry-element-invalid: ${nodeLocalName(entry)}`);
    }

    const locElements = elementChildren(entry).filter((child) => nodeLocalName(child) === 'loc');
    if (locElements.length !== 1 || locElements[0].namespaceURI !== SITEMAP_NAMESPACE) {
      throw new Error('sitemap-entry-must-have-exactly-one-standard-loc');
    }

    const loc = locElements[0];
    if (elementChildren(loc).length > 0) throw new Error('sitemap-loc-must-contain-text-only');
    for (const child of Array.from(loc.childNodes || [])) {
      if (![3, 4, 8].includes(child.nodeType)) throw new Error('sitemap-loc-node-type-invalid');
    }

    const value = String(loc.textContent || '').trim();
    if (!value) throw new Error('sitemap-loc-empty');
    urls.push(value);
  }

  return { kind, urls };
}

function applyDuplicatePolicy(urls) {
  const seen = new Set();
  const duplicates = [];
  for (const url of urls) {
    if (seen.has(url)) duplicates.push(url);
    seen.add(url);
  }
  if (duplicates.length > 0) {
    throw new Error(`sitemap-duplicate-urls: ${duplicates.join(', ')}`);
  }
  return urls;
}

export function extractSitemapUrls(xml) {
  const parsed = parseSitemapXml(xml);
  if (parsed.kind !== 'urlset') throw new Error('sitemap-urlset-required');
  return applyDuplicatePolicy(parsed.urls);
}

export function extractRobotsSitemapUrls(robotsText, baseUrl) {
  if (typeof robotsText !== 'string' || robotsText.trim() === '') throw new Error('robots-empty-response');
  const base = new URL(baseUrl);
  const sitemapUrls = [...robotsText.matchAll(/^\s*Sitemap:\s*(\S+)\s*$/gim)].map((match) => match[1]);
  if (sitemapUrls.length === 0) throw new Error('robots-has-no-sitemap-directives');

  const seen = new Set();
  for (const value of sitemapUrls) {
    const url = new URL(value, base);
    if (url.origin !== base.origin) throw new Error(`robots-sitemap-cross-origin: ${value}`);
    if (url.search || url.hash || url.username || url.password) {
      throw new Error(`robots-sitemap-query-fragment-or-credentials: ${value}`);
    }
    if (seen.has(url.href)) throw new Error(`robots-duplicate-sitemap: ${url.href}`);
    seen.add(url.href);
  }
  return [...seen];
}

async function cancelBody(response) {
  try {
    await response.body?.cancel();
  } catch {
    // The response may already have closed after headers were received.
  }
}

function assertSameOriginResponse(response, expectedOrigin, label) {
  if (!response.url) return;
  const finalUrl = new URL(response.url);
  if (finalUrl.origin !== expectedOrigin || finalUrl.protocol !== 'https:') {
    throw new Error(`${label}-response-origin-invalid: ${response.url}`);
  }
}

function nextRequestSignal(state, label) {
  if (Date.now() >= state.deadline) throw new Error(`${label}-total-timeout`);
  if (state.requestCount >= MAX_TOTAL_REQUESTS) {
    throw new Error(`sitemap-request-limit-exceeded: max=${MAX_TOTAL_REQUESTS}`);
  }
  state.requestCount += 1;
  const remaining = state.deadline - Date.now();
  return AbortSignal.timeout(Math.max(1, Math.min(REQUEST_TIMEOUT_MS, remaining)));
}

function validateRequestTarget(value, expectedOrigin, label) {
  const target = new URL(value);
  if (
    target.protocol !== 'https:'
    || target.origin !== expectedOrigin
    || target.username !== ''
    || target.password !== ''
  ) {
    throw new Error(`${label}-redirect-cross-origin: ${target.href}`);
  }
  return target;
}

async function fetchSameOrigin(url, { fetchImpl, expectedOrigin, label, state, options }) {
  let current = validateRequestTarget(url, expectedOrigin, label);

  for (let redirectCount = 0; redirectCount <= MAX_SAME_ORIGIN_REDIRECTS; redirectCount += 1) {
    const response = await fetchImpl(current.href, {
      ...options,
      signal: nextRequestSignal(state, label),
      redirect: 'manual',
    });

    if (!REDIRECT_STATUSES.has(response.status)) {
      assertSameOriginResponse(response, expectedOrigin, label);
      return response;
    }

    const location = response.headers?.get?.('location');
    await cancelBody(response);
    if (!location) throw new Error(`${label}-redirect-missing-location: ${current.href}`);
    if (redirectCount >= MAX_SAME_ORIGIN_REDIRECTS) {
      throw new Error(`${label}-too-many-redirects: ${current.href}`);
    }

    let next;
    try {
      next = new URL(location, current);
    } catch {
      throw new Error(`${label}-redirect-invalid-location: ${current.href}`);
    }

    // Validate the next hop before the runner sends any request to it.
    current = validateRequestTarget(next.href, expectedOrigin, label);
  }

  throw new Error(`${label}-too-many-redirects: ${url}`);
}

async function readTextBounded(response, maxBytes, label) {
  const declaredLength = response.headers?.get?.('content-length');
  if (declaredLength !== null && declaredLength !== undefined && declaredLength !== '') {
    const parsedLength = Number(declaredLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      await cancelBody(response);
      throw new Error(`${label}-response-too-large: content-length=${parsedLength} max=${maxBytes}`);
    }
  }

  const reader = response.body?.getReader?.();
  if (!reader) {
    const value = await response.text();
    const byteLength = new TextEncoder().encode(value).byteLength;
    if (byteLength > maxBytes) throw new Error(`${label}-response-too-large: bytes=${byteLength} max=${maxBytes}`);
    return value;
  }

  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new Error(`${label}-response-too-large: bytes-over-limit max=${maxBytes}`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock?.();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(combined);
  } catch {
    throw new Error(`${label}-response-not-valid-utf8`);
  }
}

async function fetchText(url, { fetchImpl, expectedOrigin, label, state, maxBytes }) {
  const response = await fetchSameOrigin(url, {
    fetchImpl,
    expectedOrigin,
    label,
    state,
    options: {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache',
        'Pragma': 'no-cache',
        'User-Agent': 'I-Feel-Sitemap-Verify/1.0',
      },
    },
  });
  if (response.status !== 200) {
    await cancelBody(response);
    throw new Error(`${label}-http-${response.status}: ${url}`);
  }
  return readTextBounded(response, maxBytes, label);
}

async function collectSitemapPages(sitemapUrl, state, depth = 0) {
  if (depth > MAX_SITEMAP_DEPTH) throw new Error(`sitemap-index-depth-exceeded: max=${MAX_SITEMAP_DEPTH}`);
  const normalized = new URL(sitemapUrl).href;
  if (state.visitedSitemaps.has(normalized)) throw new Error(`sitemap-cycle-or-duplicate-reference: ${normalized}`);
  if (state.sitemapCount >= MAX_SITEMAP_FILES) {
    throw new Error(`sitemap-file-limit-exceeded: max=${MAX_SITEMAP_FILES}`);
  }
  state.visitedSitemaps.add(normalized);

  const xml = await fetchText(normalized, {
    fetchImpl: state.fetchImpl,
    expectedOrigin: state.base.origin,
    label: 'sitemap',
    state,
    maxBytes: MAX_SITEMAP_BYTES,
  });
  state.sitemapCount += 1;
  const parsed = parseSitemapXml(xml);

  if (parsed.kind === 'sitemapindex') {
    const nested = applyDuplicatePolicy(parsed.urls);
    for (const value of nested) {
      const url = new URL(value);
      if (url.origin !== state.base.origin || url.protocol !== 'https:' || url.search || url.hash || url.username || url.password) {
        throw new Error(`nested-sitemap-noncanonical-url: ${value}`);
      }
      await collectSitemapPages(url.href, state, depth + 1);
    }
    return;
  }

  if (parsed.kind !== 'urlset') throw new Error(`sitemap-root-kind-invalid: ${normalized}`);
  const urls = applyDuplicatePolicy(parsed.urls);

  for (const value of urls) {
    const url = new URL(value);
    if (url.origin !== state.base.origin || url.protocol !== 'https:') {
      throw new Error(`sitemap-page-cross-origin: ${value}`);
    }
    if (url.search || url.hash || url.username || url.password) {
      throw new Error(`sitemap-url-has-query-or-fragment-or-credentials: ${value}`);
    }

    const previousCount = state.pageUrlCounts.get(url.href) || 0;
    if (previousCount > 0) {
      if (
        !state.allowDuplicateUrls
        || !PRE_DEPLOY_DUPLICATE_URLS.has(url.href)
        || previousCount >= 2
      ) {
        throw new Error(`sitemap-duplicate-urls-across-files: ${url.href}`);
      }
      state.duplicatePageUrls.add(url.href);
    } else if (state.pageUrls.size >= MAX_SITEMAP_URLS) {
      throw new Error(`sitemap-url-limit-exceeded: max=${MAX_SITEMAP_URLS}`);
    }

    state.pageUrlCounts.set(url.href, previousCount + 1);
    state.pageUrls.add(url.href);
  }
}

export async function verifySitemap({
  baseUrl,
  fetchImpl = globalThis.fetch,
  concurrency = DEFAULT_CONCURRENCY,
  allowDuplicateUrls = false,
} = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('fetch-unavailable');
  const base = new URL(baseUrl || 'https://i-feel.co.il/');
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
    throw new Error('sitemap-base-url-must-be-clean-https-origin');
  }

  const state = {
    base,
    fetchImpl,
    visitedSitemaps: new Set(),
    pageUrls: new Set(),
    pageUrlCounts: new Map(),
    duplicatePageUrls: new Set(),
    allowDuplicateUrls,
    sitemapCount: 0,
    requestCount: 0,
    deadline: Date.now() + MAX_TOTAL_DURATION_MS,
  };

  const robotsUrl = new URL('/robots.txt', base);
  const robotsText = await fetchText(robotsUrl, {
    fetchImpl,
    expectedOrigin: base.origin,
    label: 'robots',
    state,
    maxBytes: MAX_ROBOTS_BYTES,
  });
  const declaredSitemaps = extractRobotsSitemapUrls(robotsText, base);

  for (const sitemapUrl of declaredSitemaps) await collectSitemapPages(sitemapUrl, state);
  const urls = [...state.pageUrls];
  if (urls.length === 0) throw new Error('sitemap-contains-no-page-urls');

  const failures = [];
  let failureCount = 0;
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(Number(concurrency) || DEFAULT_CONCURRENCY, 16, urls.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      if (Date.now() >= state.deadline) {
        const unprocessed = urls.length - nextIndex;
        if (unprocessed > 0) {
          nextIndex = urls.length;
          failureCount += unprocessed;
          if (failures.length < MAX_FAILURE_DETAILS) {
            failures.push({ error: `sitemap-total-timeout; unprocessed=${unprocessed}` });
          }
        }
        return;
      }
      const index = nextIndex++;
      if (index >= urls.length) return;
      const url = urls[index];
      let response;
      try {
        response = await fetchSameOrigin(url, {
          fetchImpl,
          expectedOrigin: base.origin,
          label: 'sitemap-page',
          state,
          options: {
            method: 'GET',
            cache: 'no-store',
            headers: {
              'Cache-Control': 'no-cache',
              'Pragma': 'no-cache',
              'User-Agent': 'I-Feel-Sitemap-Verify/1.0',
            },
          },
        });
        if (response.status !== 200) {
          failureCount += 1;
          if (failures.length < MAX_FAILURE_DETAILS) failures.push({ url, status: response.status });
        }
      } catch (error) {
        failureCount += 1;
        if (failures.length < MAX_FAILURE_DETAILS) failures.push({ url, error: error?.message || String(error) });
      } finally {
        if (response) await cancelBody(response);
      }
    }
  });

  await Promise.all(workers);
  if (failureCount > 0) {
    const summary = failures.map((failure) => (
      failure.status
        ? `HTTP ${failure.status} ${failure.url}`
        : `ERROR ${failure.url || ''} ${failure.error}`
    ));
    const omitted = failureCount > failures.length ? `; omitted=${failureCount - failures.length}` : '';
    throw new Error(`sitemap-integrity-failed count=${failureCount}/${urls.length}: ${summary.join(' | ')}${omitted}`);
  }

  return {
    sitemapCount: state.sitemapCount,
    sitemapUrls: [...state.visitedSitemaps],
    count: urls.length,
    urls,
    duplicateCount: state.duplicatePageUrls.size,
    duplicates: [...state.duplicatePageUrls],
    requestCount: state.requestCount,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const baseIndex = args.indexOf('--base-url');
  const baseUrl = baseIndex >= 0 ? args[baseIndex + 1] : 'https://i-feel.co.il/';
  const allowDuplicateUrls = args.includes('--allow-duplicates');
  const result = await verifySitemap({ baseUrl, allowDuplicateUrls });
  console.log(`SITEMAP_OK sitemaps=${result.sitemapCount} urls=${result.count} duplicate_warnings=${result.duplicateCount} requests=${result.requestCount} base=${new URL(baseUrl).origin}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error?.message || String(error));
    process.exitCode = 1;
  });
}
