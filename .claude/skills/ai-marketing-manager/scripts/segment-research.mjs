import { lstat, readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { createHash } from 'node:crypto';

const bounded = (s, max) => typeof s === 'string' && s.trim().length > 0 && s.length <= max;
const validDate = s => typeof s === 'string' && Number.isFinite(Date.parse(s));
function israelDate(now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
function publicUrl(s) {
  if (!bounded(s, 700)) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.') && !u.hostname.endsWith('.local');
  } catch { return false; }
}

// The controller reads a private, operator-prepared research packet. It does not
// give workers browsing permissions or convert a public project into a lead.
export async function readSegmentResearch({ config, route, now = new Date() }) {
  const base = { status: 'SOURCE_REQUIRED', classification: 'research_candidate_unqualified', qualifiedLeadCount: null, contactAuthorized: false, rows: [] };
  if (!/^V(?:0[1-9]|10)$/u.test(route)) return base;
  if (!isAbsolute(config.runtimeRoot ?? '')) return { ...base, status: 'RESEARCH_CONFIG_INVALID' };
  const date = israelDate(now);
  const stateRoot = join(config.runtimeRoot, 'state');
  const path = join(stateRoot, `brown-segment-research-${date}.json`);
  try {
    const meta = await lstat(path);
    if (!meta.isFile() || meta.isSymbolicLink() || meta.size > 100_000) throw new Error('invalid');
    const rel = relative(await realpath(stateRoot), await realpath(path));
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('invalid');
    const raw = await readFile(path, 'utf8');
    if (Buffer.byteLength(raw) > 100_000) throw new Error('invalid');
    const packet = JSON.parse(raw);
    if (packet.schemaVersion !== 1 || packet.workDate !== date || !validDate(packet.generatedAt)
      || Date.parse(packet.generatedAt) > now.getTime() + 60_000
      || now.getTime() - Date.parse(packet.generatedAt) > 72 * 3600_000
      || !Array.isArray(packet.rows) || packet.rows.length > 30) throw new Error('invalid');
    const rows = packet.rows.filter(r => r.route === route);
    if (rows.length > 3) throw new Error('invalid');
    const seen = new Set();
    for (const r of rows) {
      if (r.classification !== 'research_candidate_unqualified' || !bounded(r.candidateName, 200)
        || !publicUrl(r.sourceUrl) || !bounded(r.signal, 1800) || !bounded(r.nextAction, 1200)
        || !bounded(r.draftInquiry, 2000) || !validDate(r.observedAt)
        || Date.parse(r.observedAt) > now.getTime() + 60_000
        || now.getTime() - Date.parse(r.observedAt) > 72 * 3600_000
        || !(r.evidenceDate === null || validDate(r.evidenceDate))
        || !Array.isArray(r.unknowns) || !r.unknowns.length || r.unknowns.length > 8
        || r.unknowns.some(s => !bounded(s, 400)) || seen.has(r.sourceUrl)) throw new Error('invalid');
      seen.add(r.sourceUrl);
    }
    const result = { ...base, status: rows.length ? 'RESEARCH_READY_FOR_REVIEW' : 'SOURCE_REQUIRED', workDate: date,
      generatedAt: packet.generatedAt, packetDigest: createHash('sha256').update(raw).digest('hex'),
      scope: 'Public research only. Publication date and project stage may be unknown. Revalidate before any contact; no purchase interest, contact permission, CRM deduplication or acquisition is proven.',
      rows: rows.map(r => ({ route: r.route, candidateName: r.candidateName, sourceUrl: r.sourceUrl,
        signal: r.signal, evidenceDate: r.evidenceDate, observedAt: r.observedAt, unknowns: r.unknowns,
        nextAction: r.nextAction, draftInquiry: r.draftInquiry, classification: r.classification })) };
    if (JSON.stringify(result).length > 17_500) return { ...base, status: 'RESEARCH_OVER_LIMIT' };
    return result;
  } catch (e) {
    return { ...base, status: e.code === 'ENOENT' ? 'SOURCE_REQUIRED' : 'RESEARCH_INVALID_OR_STALE' };
  }
}
