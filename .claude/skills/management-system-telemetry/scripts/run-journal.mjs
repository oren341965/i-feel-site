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

async function fetchJournal({baseUrl, siteToken, fetchImpl = fetch}) {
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
  return Buffer.concat(chunks).toString('utf8');
}

export async function readRunJournal(options) {
  const matched = matchRunJournal(await fetchJournal(options), options.expected);
  return {verified:true,...matched,observedAt:(options.now ?? (()=>new Date()))().toISOString(),source:'/runs'};
}

// Inspection is not a successful-run attestation. It distinguishes a confirmed
// missing key from duplicate rows, wrong hosts, malformed pages and GET failures.
export function inspectRunJournalHtml(html, expected) {
  if (typeof html !== 'string' || Buffer.byteLength(html)>8*1024*1024
      || !RUN_KEY.test(expected.runKey??'') || !SLUG.test(expected.hostSlug??'')) throw new Error('MANAGEMENT_JOURNAL_INPUT_INVALID');
  const rows=[...html.matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map(row=>
    [...row[0].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(cell=>text(cell[1])));
  const valid=rows.filter(c=>c.length===8 && RUN_KEY.test(c[0].split(' ').at(-1))
    && /^[a-z0-9][a-z0-9-]{1,80} (running|succeeded|failed|blocked)$/.test(c[1])
    && /^\d+ \/ \d+ \/ \d+$/.test(c[4]));
  if (!/<table\b/.test(html) || !/<\/table>/.test(html) || valid.length===0) throw new Error('MANAGEMENT_JOURNAL_SHAPE_INVALID');
  const matches=rows.filter(c=>c[0]?.split(' ').at(-1)===expected.runKey);
  if (matches.length>1) throw new Error('MANAGEMENT_JOURNAL_RUN_NOT_UNIQUE');
  if (!matches.length) return {found:false,runKey:expected.runKey,hostSlug:expected.hostSlug};
  const c=matches[0];
  if (!valid.includes(c) || c[1].split(' ')[0]!==expected.hostSlug
      || !/^[a-z0-9][a-z0-9_-]{1,63}$/.test(c[2]) || c[6].length>300) throw new Error('MANAGEMENT_JOURNAL_BINDING_MISMATCH');
  const counters=c[4].split(' / ').map(Number);
  if (!counters.every(Number.isSafeInteger)) throw new Error('MANAGEMENT_JOURNAL_BINDING_MISMATCH');
  return {found:true,runKey:expected.runKey,hostSlug:expected.hostSlug,status:c[1].split(' ')[1],
    mode:c[2],evidenceRef:c[6],externalWrites:counters[1],externalSends:counters[2]};
}

export async function inspectRunJournal(options) {
  const result=inspectRunJournalHtml(await fetchJournal(options),options.expected);
  return {inspectionVerified:true,...result,observedAt:(options.now??(()=>new Date()))().toISOString(),source:'/runs'};
}
