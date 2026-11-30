// Read-back is independent of the POST response. Unknown page shapes fail closed.
const RUN_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{3,159}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{1,80}$/;
const text = html => html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/\s+/g, ' ').trim();

export function matchRunJournal(html, expected) {
  if (typeof html !== 'string' || Buffer.byteLength(html) > 8 * 1024 * 1024
      || !RUN_KEY.test(expected.runKey ?? '') || !SLUG.test(expected.hostSlug ?? '')
      || !['running','succeeded','failed','blocked'].includes(expected.status)
      || typeof expected.evidenceRef !== 'string' || !expected.evidenceRef) {
    throw new Error('MANAGEMENT_JOURNAL_INPUT_INVALID');
  }
  const rows = [...html.matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map(row =>
    [...row[0].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(cell => text(cell[1])));
  const matches = rows.filter(cells => cells.length === 8
    && cells[0].split(' ').at(-1) === expected.runKey);
  if (matches.length !== 1) throw new Error('MANAGEMENT_JOURNAL_RUN_NOT_UNIQUE');
  const cells = matches[0];
  const counters = cells[4].match(/^(\d+) \/ (\d+) \/ (\d+)$/);
  if (cells[1] !== expected.hostSlug + ' ' + expected.status
      || cells[2] !== expected.mode || cells[6] !== expected.evidenceRef
      || !counters || Number(counters[2]) !== 0 || Number(counters[3]) !== 0) {
    throw new Error('MANAGEMENT_JOURNAL_BINDING_MISMATCH');
  }
  return { runKey: expected.runKey, hostSlug: expected.hostSlug, status: expected.status,
    mode: expected.mode, evidenceRef: expected.evidenceRef, externalWrites: 0, externalSends: 0 };
}

export async function readRunJournal({baseUrl, siteToken, expected, fetchImpl = fetch, now = () => new Date()}) {
  const response = await fetchImpl(new URL('/runs', baseUrl), {
    method: 'GET', redirect: 'error', cache: 'no-store',
    headers: {'OAI-Sites-Authorization': 'Bearer ' + siteToken, 'Cache-Control': 'no-cache'},
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error('MANAGEMENT_JOURNAL_READ_FAILED');
  if (Number(response.headers.get('content-length') ?? 0) > 8 * 1024 * 1024) throw new Error('MANAGEMENT_JOURNAL_OVER_LIMIT');
  const reader = response.body.getReader(); let total = 0; const chunks = [];
  try {
    for (;;) { const part = await reader.read(); if (part.done) break;
      total += part.value.length; if (total > 8 * 1024 * 1024) throw new Error('MANAGEMENT_JOURNAL_OVER_LIMIT');
      chunks.push(Buffer.from(part.value));
    }
  } finally { await reader.cancel().catch(() => {}); }
  const matched = matchRunJournal(Buffer.concat(chunks).toString('utf8'), expected);
  return {verified: true, ...matched, observedAt: now().toISOString(), source: '/runs'};
}
