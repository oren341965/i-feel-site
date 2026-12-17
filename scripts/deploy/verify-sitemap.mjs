import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const DEFAULT_CONCURRENCY = 8;
const REQUEST_TIMEOUT_MS = 45_000;
const MAX_SAME_ORIGIN_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function decodeXmlEntities(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, token) => {
    const lower = token.toLowerCase();
    if (lower === 'amp') return '&';
    if (lower === 'lt') return '<';
    if (lower === 'gt') return '>';
    if (lower === 'quot') return '"';
    if (lower === 'apos') return "'";
    if (lower.startsWith('#x')) return String.fromCodePoint(Number.parseInt(lower.slice(2), 16));
    if (lower.startsWith('#')) return String.fromCodePoint(Number.parseInt(lower.slice(1), 10));
    return entity;
  });
}

export function extractSitemapUrls(xml, { allowDuplicates = false, onDuplicate = null } = {}) {
  if (typeof xml !== 'string' || xml.trim() === '') throw new Error('sitemap-empty-response');
  const urls = [...xml.matchAll(/<loc\b[^>]*>([\s\S]*?)<\/loc>/gi)]
    .map((match) => decodeXmlEntities(match[1].trim()))
    .filter(Boolean);
  if (urls.length === 0) throw new Error('sitemap-contains-no-loc-entries');

  const seen = new Set();
  const duplicates = [];
  for (const url of urls) {
    if (seen.has(url)) duplicates.push(url);
    seen.add(url);
  }
  if (duplicates.length > 0 && !allowDuplicates) throw new Error(`sitemap-duplicate-urls: ${duplicates.join(', ')}`);
  if (typeof onDuplicate === 'function') for (const url of duplicates) onDuplicate(url);
  return urls;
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
    if (url.search || url.hash) throw new Error(`robots-sitemap-query-or-fragment: ${value}`);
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
  if (finalUrl.origin !== expectedOrigin) throw new Error(`${label}-redirected-cross-origin: ${response.url}`);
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

async function fetchSameOrigin(url, { fetchImpl, expectedOrigin, label, options }) {
  let current = validateRequestTarget(url, expectedOrigin, label);
  const signal = options.signal || AbortSignal.timeout(REQUEST_TIMEOUT_MS);

  for (let redirectCount = 0; redirectCount <= MAX_SAME_ORIGIN_REDIRECTS; redirectCount += 1) {
    const response = await fetchImpl(current.href, {
      ...options,
      signal,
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

async function fetchText(url, { fetchImpl, expectedOrigin, label }) {
  const response = await fetchSameOrigin(url, {
    fetchImpl,
    expectedOrigin,
    label,
    options: {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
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
  return response.text();
}

async function collectSitemapPages(sitemapUrl, state) {
  const normalized = new URL(sitemapUrl).href;
  if (state.visitedSitemaps.has(normalized)) throw new Error(`sitemap-cycle-or-duplicate-reference: ${normalized}`);
  state.visitedSitemaps.add(normalized);

  const xml = await fetchText(normalized, {
    fetchImpl: state.fetchImpl,
    expectedOrigin: state.base.origin,
    label: 'sitemap',
  });
  state.sitemapCount += 1;

  if (/<sitemapindex\b/i.test(xml)) {
    const nested = extractSitemapUrls(xml);
    for (const value of nested) {
      const url = new URL(value, state.base);
      if (url.origin !== state.base.origin || url.search || url.hash) {
        throw new Error(`nested-sitemap-noncanonical-url: ${value}`);
      }
      await collectSitemapPages(url.href, state);
    }
    return;
  }

  if (!/<urlset\b/i.test(xml)) throw new Error(`sitemap-unknown-root: ${normalized}`);
  const urls = extractSitemapUrls(xml, {
    allowDuplicates: state.allowDuplicateUrls,
    onDuplicate: (value) => state.duplicatePageUrls.add(value),
  });
  for (const value of urls) {
    const url = new URL(value);
    if (url.origin !== state.base.origin) throw new Error(`sitemap-cross-origin-url: ${value}`);
    if (url.search || url.hash) throw new Error(`sitemap-url-has-query-or-fragment: ${value}`);
    if (state.pageUrls.has(url.href)) {
      if (!state.allowDuplicateUrls) throw new Error(`sitemap-duplicate-urls-across-files: ${url.href}`);
      state.duplicatePageUrls.add(url.href);
      continue;
    }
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
  if (base.protocol !== 'https:') throw new Error('sitemap-base-url-must-use-https');

  const robotsUrl = new URL('/robots.txt', base);
  const robotsText = await fetchText(robotsUrl, {
    fetchImpl,
    expectedOrigin: base.origin,
    label: 'robots',
  });
  const declaredSitemaps = extractRobotsSitemapUrls(robotsText, base);
  const state = {
    base,
    fetchImpl,
    visitedSitemaps: new Set(),
    pageUrls: new Set(),
    duplicatePageUrls: new Set(),
    allowDuplicateUrls,
    sitemapCount: 0,
  };

  for (const sitemapUrl of declaredSitemaps) await collectSitemapPages(sitemapUrl, state);
  const urls = [...state.pageUrls];
  if (urls.length === 0) throw new Error('sitemap-contains-no-page-urls');

  const failures = [];
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(Number(concurrency) || DEFAULT_CONCURRENCY, urls.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= urls.length) return;
      const url = urls[index];
      let response;
      try {
        response = await fetchSameOrigin(url, {
          fetchImpl,
          expectedOrigin: base.origin,
          label: 'sitemap-page',
          options: {
            method: 'GET',
            cache: 'no-store',
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            headers: {
              'Cache-Control': 'no-cache',
              'Pragma': 'no-cache',
              'User-Agent': 'I-Feel-Sitemap-Verify/1.0',
            },
          },
        });
        if (response.status !== 200) failures.push({ url, status: response.status });
      } catch (error) {
        failures.push({ url, error: error?.message || String(error) });
      } finally {
        if (response) await cancelBody(response);
      }
    }
  });

  await Promise.all(workers);
  if (failures.length > 0) {
    const summary = failures.map((failure) => (
      failure.status
        ? `HTTP ${failure.status} ${failure.url}`
        : `ERROR ${failure.url} ${failure.error}`
    ));
    throw new Error(`sitemap-integrity-failed count=${failures.length}/${urls.length}: ${summary.join(' | ')}`);
  }

  return {
    sitemapCount: state.sitemapCount,
    sitemapUrls: [...state.visitedSitemaps],
    count: urls.length,
    urls,
    duplicateCount: state.duplicatePageUrls.size,
    duplicates: [...state.duplicatePageUrls],
  };
}

async function main() {
  const args = process.argv.slice(2);
  const baseIndex = args.indexOf('--base-url');
  const baseUrl = baseIndex >= 0 ? args[baseIndex + 1] : 'https://i-feel.co.il/';
  const allowDuplicateUrls = args.includes('--allow-duplicates');
  const result = await verifySitemap({ baseUrl, allowDuplicateUrls });
  console.log(`SITEMAP_OK sitemaps=${result.sitemapCount} urls=${result.count} duplicate_warnings=${result.duplicateCount} base=${new URL(baseUrl).origin}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error?.message || String(error));
    process.exitCode = 1;
  });
}
