#!/usr/bin/env node
// H02 is an existing Google Ads child of the sales manager. This entrypoint is
// a manual, read-only assignment pilot, never an independent agent or scheduler.
import { open, mkdir, readFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { collectGoogleAdsReadOnly } from '../../google-ads-manager/scripts/google-ads-readonly.mjs';
import { runManagedMorning, reportManagedRun } from './run-morning-managed.mjs';

const HOST = 'desktop-d1d7o8u';
const CAPABILITY = 'ai-sales-manager';
const ACCOUNT = '2514971872';
const ID = /^[0-9]{1,20}$/;
const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{3,159}$/;
const fail = code => Object.assign(new Error(code), { code });

function input({ assignmentId, runKey, now }) {
  if (!ID.test(assignmentId ?? '') || typeof assignmentId !== 'string'
      || typeof runKey !== 'string' || !KEY.test(runKey)
      || !runKey.startsWith('brown-h02-' + assignmentId + '-')
      || !(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw fail('H02_ASSIGNMENT_INPUT_INVALID');
  }
}

function summarize(data, observedAt) {
  const evidenceTime = Date.parse(data?.connection?.evidenceTime);
  const age = observedAt.getTime() - evidenceTime;
  const safety = data?.safety;
  if (data?.mode !== 'READ_ONLY' || data.maturity !== 0
      || data.connection?.status !== 'CONNECTED_READ_ONLY'
      || data.connection.accessible !== true || data.connection.accountId !== ACCOUNT
      || data.account?.id !== ACCOUNT || !Number.isFinite(age) || age < -60_000 || age > 900_000
      || safety?.mutationMethodsAvailable !== false || safety.platformWrites !== 0
      || safety.budgetChanges !== 0 || safety.externalSends !== 0
      || !Array.isArray(data.campaigns) || !Array.isArray(data.searchTerms)
      || data.searchTerms.length > 100 || data.period !== 'LAST_30_DAYS') {
    throw fail('H02_READ_ONLY_EVIDENCE_INVALID');
  }
  const ids = data.campaigns.map(row => row.id);
  if (ids.some(id => typeof id !== 'string' || !ID.test(id)) || new Set(ids).size !== ids.length) {
    throw fail('H02_CAMPAIGN_RECONCILIATION_FAILED');
  }
  // Do not retain service-account identity, campaign names, search text or PII.
  return {
    evidenceTime: new Date(evidenceTime).toISOString(),
    period: data.period, campaignRows: ids.length, searchTermRows: data.searchTerms.length,
    platformWrites: 0, budgetChanges: 0, externalSends: 0,
  };
}

export async function runH02ParentPilot({
  assignmentId, runKey, configPath, telemetryCommandPath,
  now = new Date(), clock = () => new Date(),
  collector = collectGoogleAdsReadOnly, reporter = reportManagedRun,
} = {}) {
  input({ assignmentId, runKey, now });
  const config = JSON.parse((await readFile(configPath, 'utf8')).replace(/^\uFEFF/u, ''));
  if (config.maturity !== 0 || typeof config.runtimeRoot !== 'string'
      || !isAbsolute(config.runtimeRoot)) throw fail('H02_RUNTIME_CONFIG_INVALID');
  const directory = join(config.runtimeRoot, 'state', 'assignment-receipts');
  await mkdir(directory, { recursive: true });
  const evidencePath = join(directory, runKey + '.json');
  let file;
  try { file = await open(evidencePath, 'wx'); }
  catch (error) {
    if (error.code === 'EEXIST') throw fail('H02_EXISTING_ATTEMPT_RECONCILE_FIRST');
    throw fail('H02_RECEIPT_STORAGE_UNAVAILABLE');
  }
  const receipt = {
    schemaVersion: 1, route: 'H02', assignmentId, runKey,
    source: { boardId: '2765689426', itemId: '13424412406', replyId: assignmentId },
    ownerAgent: 'ai-marketing-manager', parentCapability: CAPABILITY,
    workerCapability: 'google-ads-manager', execution: 'manual', independentWorker: false,
    status: 'claimed', claimedAt: now.toISOString(), ack: null, result: null,
    qualifiedLeadOutcome: 'NOT_ASSESSED',
  };
  const persist = async () => {
    const bytes = Buffer.from(JSON.stringify(receipt, null, 2) + '\n', 'utf8');
    let written = 0;
    while (written < bytes.length) {
      const { bytesWritten } = await file.write(bytes, written, bytes.length - written, written);
      if (bytesWritten === 0) throw fail('H02_RECEIPT_STORAGE_UNAVAILABLE');
      written += bytesWritten;
    }
    await file.truncate(bytes.length);
    await file.sync();
  };
  let activeRunId;
  let summary;
  try {
    await persist();
    await runManagedMorning({
      configPath, telemetryCommandPath, now, runKey,
      manager: async () => {
        summary = summarize(await collector({ configPath, now }), clock());
        return summary;
      },
      reporter: async (envelope, options) => {
        const digest = summary && createHash('sha256').update(JSON.stringify(summary)).digest('hex');
        const evidenceRef = 'monday:' + assignmentId + ':brown:h02' + (digest ? ':sha256:' + digest : '');
        const response = await reporter({ ...envelope, evidenceRef }, options);
        const run = response?.run;
        if (response?.ok !== true || run?.runKey !== runKey || run.capabilitySlug !== CAPABILITY
            || run.hostSlug !== HOST || run.status !== envelope.status
            || !Number.isSafeInteger(run.id) || run.id <= 0
            || (activeRunId !== undefined && activeRunId !== run.id)) {
          throw fail('H02_AUTHENTICATED_RECEIPT_MISMATCH');
        }
        activeRunId = run.id;
        const event = { runId: run.id, status: run.status, hostSlug: run.hostSlug,
          capabilitySlug: run.capabilitySlug, receivedAt: clock().toISOString(), evidenceRef };
        if (envelope.status === 'running') {
          receipt.ack = event;
          receipt.status = 'acknowledged';
        } else {
          receipt.result = { ...event, ...(summary ? { summary, evidenceDigest: digest } : {}) };
          receipt.status = envelope.status;
        }
        await persist();
        return response;
      },
    });
    return { ...receipt, evidencePath };
  } catch (error) {
    // A terminal failure acknowledged by the server remains a failure. An
    // ambiguous transport outcome needs reconciliation before any retry.
    if (receipt.status !== 'failed') receipt.status = 'requires_reconciliation';
    receipt.failureCode = ['H02_READ_ONLY_EVIDENCE_INVALID','H02_CAMPAIGN_RECONCILIATION_FAILED',
      'H02_AUTHENTICATED_RECEIPT_MISMATCH'].includes(error.code) ? error.code : 'H02_READ_OR_REPORT_FAILED';
    await persist();
    throw fail(receipt.failureCode);
  } finally { await file.close(); }
}

function args(argv) {
  const names = new Map([['--assignment-id','assignmentId'],['--run-key','runKey'],
    ['--config','configPath'],['--telemetry-command','telemetryCommandPath']]);
  const result = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = names.get(argv[i]);
    if (!key || !argv[i + 1] || Object.hasOwn(result, key)) throw fail('H02_CLI_ARGUMENT_INVALID');
    result[key] = argv[i + 1];
  }
  if (!result.configPath || !result.telemetryCommandPath) throw fail('H02_CLI_ARGUMENT_INVALID');
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await runH02ParentPilot(args(process.argv.slice(2)));
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } catch (error) {
    const code = /^H02_[A-Z_]+$/u.test(error.code ?? '') ? error.code : 'H02_LOCAL_CONFIGURATION_FAILED';
    process.stderr.write(JSON.stringify({ ok: false, code }) + '\n');
    process.exitCode = 1;
  }
}
