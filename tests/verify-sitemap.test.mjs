import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractRobotsSitemapUrls, extractSitemapUrls, parseSitemapXml, verifySitemap } from '../scripts/deploy/verify-sitemap.mjs';

function response(status, body = '', url = '', headers = {}) {
  const normalizedHeaders = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  return {
    status,
    url,
    headers: { get: (name) => normalizedHeaders.get(String(name).toLowerCase()) ?? null },
    body: { cancel: async () => {} },
    text: async () => body,
  };
}

function robots(...sitemaps) {
  return sitemaps.map(url => `Sitemap: ${url}`).join('\n');
}

test('extracts sitemap page URLs and decodes XML entities', () => {
  const urls = extractSitemapUrls(
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://i-feel.co.il/contactus/?intent=quote&amp;src=site</loc></url></urlset>'
  );
  assert.deepEqual(urls, ['https://i-feel.co.il/contactus/?intent=quote&src=site']);
});


test('uses namespace-aware XML parsing and ignores comment lookalikes', () => {
  const xml = `<?xml version="1.0"?>
    <!-- <url><loc>https://evil.example/comment-only</loc></url> -->
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <url><loc>https://i-feel.co.il/real-page/</loc></url>
    </urlset>`;
  assert.deepEqual(extractSitemapUrls(xml), ['https://i-feel.co.il/real-page/']);
});

test('rejects namespace-smuggled loc entries, DTDs and malformed XML', () => {
  const namespaceSmuggle = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:x="urn:attacker">
    <url><loc>https://i-feel.co.il/</loc><x:loc>https://evil.example/</x:loc></url>
  </urlset>`;
  assert.throws(() => extractSitemapUrls(namespaceSmuggle), /exactly-one-standard-loc/);

  const doctype = `<!DOCTYPE urlset [<!ENTITY target "https://evil.example/">]>
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>&target;</loc></url></urlset>`;
  assert.throws(() => extractSitemapUrls(doctype), /doctype-or-entity-declaration-not-allowed/);

  const malformed = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://i-feel.co.il/</url></urlset>`;
  assert.throws(() => extractSitemapUrls(malformed), /sitemap-xml-invalid/);
});

test('bounds robots response size before parsing', async () => {
  const tooLargeRobots = 'x'.repeat(256 * 1024 + 1);
  const fetchImpl = async (url) => response(
    200,
    tooLargeRobots,
    String(url),
    { 'content-length': String(tooLargeRobots.length) }
  );
  await assert.rejects(
    verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl }),
    /robots-response-too-large/
  );
});

test('bounds sitemap response size before XML parsing', async () => {
  const fetchImpl = async (url) => {
    const value = String(url);
    if (value.endsWith('/robots.txt')) return response(200, robots('https://i-feel.co.il/sitemap.xml'), value);
    return response(200, '<urlset/>', value, { 'content-length': String(5 * 1024 * 1024 + 1) });
  };
  await assert.rejects(
    verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl }),
    /sitemap-response-too-large/
  );
});

test('parses both checked-in source sitemaps as strict XML and keeps them globally unique', async () => {
  const main = parseSitemapXml(readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8'));
  const knx = parseSitemapXml(readFileSync(new URL('../public/sitemap-siemens-knx.xml', import.meta.url), 'utf8'));
  assert.equal(main.kind, 'urlset');
  assert.equal(knx.kind, 'urlset');
  const combined = [...main.urls, ...knx.urls];
  assert.equal(new Set(combined).size, combined.length);
});

test('bounds sitemap file count and total page URL count', async () => {
  const indexEntries = Array.from({ length: 10 }, (_, i) => (
    `<sitemap><loc>https://i-feel.co.il/child-${i}.xml</loc></sitemap>`
  )).join('');
  const indexXml = `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${indexEntries}</sitemapindex>`;
  const fileLimitFetch = async (url) => {
    const value = String(url);
    if (value.endsWith('/robots.txt')) return response(200, robots('https://i-feel.co.il/index.xml'), value);
    if (value.endsWith('/index.xml')) return response(200, indexXml, value);
    const childName = value.slice(value.lastIndexOf('/') + 1).replace('.xml', '');
    return response(200, `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://i-feel.co.il/${childName}/</loc></url></urlset>`, value);
  };
  await assert.rejects(
    verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl: fileLimitFetch }),
    /sitemap-file-limit-exceeded/
  );

  const tooManyPages = Array.from({ length: 1001 }, (_, i) => (
    `<url><loc>https://i-feel.co.il/page-${i}/</loc></url>`
  )).join('');
  const pageLimitFetch = async (url) => {
    const value = String(url);
    if (value.endsWith('/robots.txt')) return response(200, robots('https://i-feel.co.il/sitemap.xml'), value);
    return response(200, `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${tooManyPages}</urlset>`, value);
  };
  await assert.rejects(
    verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl: pageLimitFetch }),
    /sitemap-url-limit-exceeded/
  );
});

test('extracts every same-origin sitemap declared by robots.txt', () => {
  const values = extractRobotsSitemapUrls(
    robots('https://i-feel.co.il/sitemap.xml', 'https://i-feel.co.il/sitemap-siemens-knx.xml'),
    'https://i-feel.co.il/'
  );
  assert.deepEqual(values, [
    'https://i-feel.co.il/sitemap.xml',
    'https://i-feel.co.il/sitemap-siemens-knx.xml',
  ]);
});

test('rejects empty robots data, missing sitemap declarations and duplicate declarations', () => {
  assert.throws(() => extractRobotsSitemapUrls('', 'https://i-feel.co.il/'), /robots-empty-response/);
  assert.throws(() => extractRobotsSitemapUrls('User-agent: *', 'https://i-feel.co.il/'), /robots-has-no-sitemap-directives/);
  const duplicate = robots('https://i-feel.co.il/sitemap.xml', 'https://i-feel.co.il/sitemap.xml');
  assert.throws(() => extractRobotsSitemapUrls(duplicate, 'https://i-feel.co.il/'), /robots-duplicate-sitemap/);
});

test('rejects empty sitemaps and duplicate URLs within one sitemap', () => {
  assert.throws(() => extractSitemapUrls(''), /sitemap-empty-response/);
  assert.throws(() => extractSitemapUrls('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>'), /sitemap-contains-no-entries/);
  const duplicate = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://i-feel.co.il/</loc></url><url><loc>https://i-feel.co.il/</loc></url></urlset>';
  assert.throws(() => extractSitemapUrls(duplicate), /sitemap-duplicate-urls/);
});

test('checks every robots-declared sitemap and every page in each sitemap', async () => {
  const checkedPages = [];
  const fetchImpl = async (url) => {
    const value = String(url);
    if (value.endsWith('/robots.txt')) {
      return response(200, robots('https://i-feel.co.il/sitemap.xml', 'https://i-feel.co.il/sitemap-siemens-knx.xml'));
    }
    if (value.endsWith('/sitemap.xml')) {
      return response(200, '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://i-feel.co.il/</loc></url><url><loc>https://i-feel.co.il/smart-home/</loc></url></urlset>');
    }
    if (value.endsWith('/sitemap-siemens-knx.xml')) {
      return response(200, '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://i-feel.co.il/siemens-knx-products/</loc></url></urlset>');
    }
    checkedPages.push(value);
    return response(200);
  };

  const result = await verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl, concurrency: 2 });
  assert.equal(result.sitemapCount, 2);
  assert.equal(result.count, 3);
  assert.deepEqual(checkedPages.sort(), [
    'https://i-feel.co.il/',
    'https://i-feel.co.il/siemens-knx-products/',
    'https://i-feel.co.il/smart-home/',
  ]);
});

test('follows sitemap indexes and checks their child sitemaps', async () => {
  const fetchImpl = async (url) => {
    const value = String(url);
    if (value.endsWith('/robots.txt')) return response(200, robots('https://i-feel.co.il/sitemap-index.xml'));
    if (value.endsWith('/sitemap-index.xml')) {
      return response(200, '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://i-feel.co.il/pages.xml</loc></sitemap></sitemapindex>');
    }
    if (value.endsWith('/pages.xml')) {
      return response(200, '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://i-feel.co.il/</loc></url></urlset>');
    }
    return response(200);
  };
  const result = await verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl });
  assert.equal(result.sitemapCount, 2);
  assert.equal(result.count, 1);
});

test('pre-deploy mode allows only the four known cross-sitemap duplicates, exactly twice', async () => {
  const known = 'https://i-feel.co.il/siemens-knx-products/';
  const fetchFor = (urls) => async (url) => {
    const value = String(url);
    if (value.endsWith('/robots.txt')) {
      return response(200, robots(...urls.map(name => `https://i-feel.co.il/${name}`)), value);
    }
    if (value.endsWith('/sitemap.xml') || value.endsWith('/sitemap-knx.xml') || value.endsWith('/sitemap-extra.xml')) {
      return response(200, `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${known}</loc></url></urlset>`, value);
    }
    return response(200, '', value);
  };

  const allowed = await verifySitemap({
    baseUrl: 'https://i-feel.co.il/',
    fetchImpl: fetchFor(['sitemap.xml', 'sitemap-knx.xml']),
    allowDuplicateUrls: true,
  });
  assert.equal(allowed.count, 1);
  assert.equal(allowed.duplicateCount, 1);

  await assert.rejects(
    verifySitemap({
      baseUrl: 'https://i-feel.co.il/',
      fetchImpl: fetchFor(['sitemap.xml', 'sitemap-knx.xml', 'sitemap-extra.xml']),
      allowDuplicateUrls: true,
    }),
    /sitemap-duplicate-urls-across-files/
  );
});

test('pre-deploy mode does not allow arbitrary cross-sitemap duplicates', async () => {
  const unknown = 'https://i-feel.co.il/not-in-predeploy-allowlist/';
  const fetchImpl = async (url) => {
    const value = String(url);
    if (value.endsWith('/robots.txt')) {
      return response(200, robots('https://i-feel.co.il/sitemap.xml', 'https://i-feel.co.il/sitemap-knx.xml'), value);
    }
    return response(200, `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${unknown}</loc></url></urlset>`, value);
  };
  await assert.rejects(
    verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl, allowDuplicateUrls: true }),
    /sitemap-duplicate-urls-across-files/
  );
});

test('rejects duplicate page URLs across separate sitemap files', async () => {
  const fetchImpl = async (url) => {
    const value = String(url);
    if (value.endsWith('/robots.txt')) {
      return response(200, robots('https://i-feel.co.il/sitemap.xml', 'https://i-feel.co.il/sitemap-siemens-knx.xml'));
    }
    if (value.endsWith('/sitemap.xml') || value.endsWith('/sitemap-siemens-knx.xml')) {
      return response(200, '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://i-feel.co.il/siemens-knx-products/</loc></url></urlset>');
    }
    return response(200);
  };
  await assert.rejects(
    verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl }),
    /sitemap-duplicate-urls-across-files/
  );
});


test('preflight may warn on existing duplicate page URLs but still checks each unique page', async () => {
  const checkedPages = [];
  const fetchImpl = async (url) => {
    const value = String(url);
    if (value.endsWith('/robots.txt')) {
      return response(200, robots('https://i-feel.co.il/sitemap.xml', 'https://i-feel.co.il/sitemap-siemens-knx.xml'));
    }
    if (value.endsWith('/sitemap.xml')) {
      return response(200, '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://i-feel.co.il/</loc></url><url><loc>https://i-feel.co.il/siemens-knx-products/</loc></url></urlset>');
    }
    if (value.endsWith('/sitemap-siemens-knx.xml')) {
      return response(200, '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://i-feel.co.il/siemens-knx-products/</loc></url><url><loc>https://i-feel.co.il/knx-smart-home/</loc></url></urlset>');
    }
    checkedPages.push(value);
    return response(200);
  };
  const result = await verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl, allowDuplicateUrls: true });
  assert.equal(result.count, 3);
  assert.equal(result.duplicateCount, 1);
  assert.deepEqual(checkedPages.sort(), [
    'https://i-feel.co.il/',
    'https://i-feel.co.il/knx-smart-home/',
    'https://i-feel.co.il/siemens-knx-products/',
  ]);
});

test('rejects cross-origin sitemap declarations and query/fragment sitemap page URLs', async () => {
  const crossOrigin = robots('https://evil.example/sitemap.xml');
  await assert.rejects(
    verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl: async (url) => (
      String(url).endsWith('/robots.txt') ? response(200, crossOrigin) : response(200)
    ) }),
    /robots-sitemap-cross-origin/
  );

  const withQuery = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://i-feel.co.il/?q=1</loc></url></urlset>';
  await assert.rejects(
    verifySitemap({
      baseUrl: 'https://i-feel.co.il/',
      fetchImpl: async (url) => String(url).endsWith('/robots.txt')
        ? response(200, robots('https://i-feel.co.il/sitemap.xml'))
        : response(200, withQuery),
    }),
    /sitemap-url-has-query-or-fragment-or-credentials/
  );
});

test('requires robots and sitemap files to return HTTP 200', async () => {
  await assert.rejects(
    verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl: async () => response(503) }),
    /robots-http-503/
  );
  await assert.rejects(
    verifySitemap({
      baseUrl: 'https://i-feel.co.il/',
      fetchImpl: async (url) => String(url).endsWith('/robots.txt')
        ? response(200, robots('https://i-feel.co.il/sitemap.xml'))
        : response(503),
    }),
    /sitemap-http-503/
  );
});

test('blocks cross-origin redirects before sending a request to the redirect target', async () => {
  const sitemapRequests = [];
  const sitemapFetch = async (url) => {
    const value = String(url);
    sitemapRequests.push(value);
    if (value.endsWith('/robots.txt')) return response(200, robots('https://i-feel.co.il/sitemap.xml'), value);
    return response(302, '', value, { location: 'https://evil.example/sitemap.xml' });
  };

  await assert.rejects(
    verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl: sitemapFetch }),
    /sitemap-redirect-cross-origin/
  );
  assert.deepEqual(sitemapRequests, [
    'https://i-feel.co.il/robots.txt',
    'https://i-feel.co.il/sitemap.xml',
  ]);

  const pageRequests = [];
  const pageFetch = async (url) => {
    const value = String(url);
    pageRequests.push(value);
    if (value.endsWith('/robots.txt')) return response(200, robots('https://i-feel.co.il/sitemap.xml'), value);
    if (value.endsWith('/sitemap.xml')) {
      return response(200, '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://i-feel.co.il/</loc></url></urlset>', value);
    }
    return response(302, '', value, { location: 'http://127.0.0.1/admin' });
  };
  await assert.rejects(
    verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl: pageFetch }),
    /sitemap-page-redirect-cross-origin/
  );
  assert.deepEqual(pageRequests, [
    'https://i-feel.co.il/robots.txt',
    'https://i-feel.co.il/sitemap.xml',
    'https://i-feel.co.il/',
  ]);
});

test('follows only validated same-origin HTTPS redirects', async () => {
  const requested = [];
  const fetchImpl = async (url, options = {}) => {
    const value = String(url);
    requested.push({ url: value, redirect: options.redirect });
    if (value.endsWith('/robots.txt')) {
      return response(301, '', value, { location: '/robots-current.txt' });
    }
    if (value.endsWith('/robots-current.txt')) {
      return response(200, robots('https://i-feel.co.il/sitemap.xml'), value);
    }
    if (value.endsWith('/sitemap.xml')) {
      return response(302, '', value, { location: '/sitemap-current.xml' });
    }
    if (value.endsWith('/sitemap-current.xml')) {
      return response(200, '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://i-feel.co.il/</loc></url></urlset>', value);
    }
    if (value === 'https://i-feel.co.il/') {
      return response(308, '', value, { location: '/home/' });
    }
    if (value.endsWith('/home/')) return response(200, '', value);
    return response(404, '', value);
  };

  const result = await verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl });
  assert.equal(result.count, 1);
  assert.deepEqual(requested.map(item => item.url), [
    'https://i-feel.co.il/robots.txt',
    'https://i-feel.co.il/robots-current.txt',
    'https://i-feel.co.il/sitemap.xml',
    'https://i-feel.co.il/sitemap-current.xml',
    'https://i-feel.co.il/',
    'https://i-feel.co.il/home/',
  ]);
  assert.ok(requested.every(item => item.redirect === 'manual'));
});

test('rejects redirect chains that exceed the bounded same-origin hop limit', async () => {
  const fetchImpl = async (url) => {
    const value = String(url);
    if (value.endsWith('/robots.txt')) return response(200, robots('https://i-feel.co.il/sitemap.xml'), value);
    const count = Number(value.match(/hop-(\d+)/)?.[1] || 0);
    return response(302, '', value, { location: `/hop-${count + 1}` });
  };
  await assert.rejects(
    verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl }),
    /sitemap-too-many-redirects/
  );
});

test('requires every listed page to return HTTP 200', async () => {
  const xml = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://i-feel.co.il/</loc></url><url><loc>https://i-feel.co.il/smart-home/</loc></url></urlset>';
  const fetchImpl = async (url) => {
    const value = String(url);
    if (value.endsWith('/robots.txt')) return response(200, robots('https://i-feel.co.il/sitemap.xml'));
    if (value.endsWith('/sitemap.xml')) return response(200, xml);
    return response(value.endsWith('/smart-home/') ? 404 : 200);
  };

  await assert.rejects(
    verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl, concurrency: 2 }),
    /sitemap-integrity-failed count=1\/2: HTTP 404 https:\/\/i-feel.co.il\/smart-home\//
  );
});

test('passes when every page in all declared sitemaps returns HTTP 200', async () => {
  const fetchImpl = async (url) => {
    const value = String(url);
    if (value.endsWith('/robots.txt')) return response(200, robots('https://i-feel.co.il/sitemap.xml'));
    if (value.endsWith('/sitemap.xml')) {
      return response(200, '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://i-feel.co.il/</loc></url><url><loc>https://i-feel.co.il/contactus/</loc></url></urlset>');
    }
    return response(200);
  };
  const result = await verifySitemap({ baseUrl: 'https://i-feel.co.il/', fetchImpl, concurrency: 2 });
  assert.equal(result.sitemapCount, 1);
  assert.equal(result.count, 2);
});

test('production verify-live invokes the sitemap gate before reporting success', () => {
  const verifyLive = readFileSync(new URL('../scripts/deploy/verify-live.ps1', import.meta.url), 'utf8');
  const sitemapCheck = verifyLive.indexOf('node scripts/deploy/verify-sitemap.mjs --base-url $base');
  const successMessage = verifyLive.indexOf('Live smoke test completed successfully.');
  assert.ok(sitemapCheck >= 0, 'verify-live must invoke the sitemap verifier');
  assert.ok(successMessage > sitemapCheck, 'verify-live must not report success before the sitemap check');
});

test('production deployment checks the current live sitemap before FTPS upload', () => {
  const workflow = readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  const preflight = workflow.indexOf('Verify current production sitemap before upload');
  const upload = workflow.indexOf('Upload dist through persistent explicit FTPS');
  assert.ok(preflight >= 0, 'deploy workflow must include the sitemap preflight');
  assert.ok(upload > preflight, 'sitemap preflight must run before FTPS upload');
  assert.match(workflow.slice(preflight, upload), /verify-sitemap\.mjs --allow-duplicates/);
  const verifyLive = readFileSync(new URL('../scripts/deploy/verify-live.ps1', import.meta.url), 'utf8');
  assert.match(verifyLive, /verify-sitemap\.mjs --base-url/);
  assert.doesNotMatch(verifyLive, /verify-sitemap\.mjs --allow-duplicates/);
  const deployJob = workflow.slice(workflow.indexOf('  deploy:'), workflow.indexOf('  report:'));
  assert.ok(deployJob.includes("if: github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch')"));
  assert.ok(deployJob.includes('ref: ${{ github.sha }}'));
  const reportJob = workflow.slice(workflow.indexOf('  report:'));
  assert.ok(reportJob.includes("if: always() && github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch')"));
  assert.ok(verifyLive.includes('[int]$lastStatus -lt 300'));
  assert.ok(verifyLive.includes('[int]$status -ge 300'));
  const seoValidator = readFileSync(new URL('../scripts/validate-seo.mjs', import.meta.url), 'utf8');
  assert.ok(seoValidator.includes("import { parseSitemapXml }"));
  assert.ok(!seoValidator.includes('matchAll(/<loc>'));
  assert.doesNotMatch(verifyLive, /['"]--location['"]/);
  assert.ok(verifyLive.includes("'--disable',"));
  assert.ok(verifyLive.includes("        --disable `"));
  assert.ok(verifyLive.includes('[int]$lastStatus -lt 300'));
  assert.ok(verifyLive.includes('[int]$status -ge 300'));
});
