import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { orchestrateSalesSystem } from './orchestrate-sales-system.mjs';
import { respondToMayaSystemTests } from './maya-vault-bridge.mjs';
import { inspectClaudeJudgmentResponses } from './claude-vault-bridge.mjs';
import { persistMorningArtifacts, prepareVault } from './vault-runtime.mjs';
import { collectGoogleAdsReadOnly } from '../../google-ads-manager/scripts/google-ads-readonly.mjs';
import { collectAttributionReadOnly } from '../../lead-attribution-feedback/scripts/attribution-readonly.mjs';
import { refreshAttributionSnapshotReadOnly } from '../../lead-attribution-feedback/scripts/refresh-attribution-snapshot-readonly.mjs';
import { refreshMondaySalesSnapshotReadOnly } from './monday-sales-live-readonly.mjs';
import { collectMondaySnapshotReadOnly } from './monday-snapshot-readonly.mjs';
import { evaluatePaidMediaBudgetGuard } from './paid-media-budget-guard.mjs';
import { morningStage } from './morning-failure.mjs';
import { persistBrownMorningHandoff } from './brown-morning-handoff.mjs';
import { readBrownExistingPipeline } from './brown-existing-pipeline.mjs';
import { runApprovedWriter } from './bounded-crm-writer.mjs';

const DEFAULT_CONFIG = fileURLToPath(new URL('../runtime/config.example.json', import.meta.url));

function parseArgs(argv) {
  let configPath = DEFAULT_CONFIG;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] !== '--config' || !argv[index + 1]) throw new Error(`Unknown or incomplete argument: ${argv[index]}`);
    configPath = resolve(argv[index + 1]);
    index += 1;
  }
  return { configPath };
}
export async function runMorningDryRun({
  configPath = DEFAULT_CONFIG,
  now,
  googleAdsCollector = collectGoogleAdsReadOnly,
  attributionCollector = collectAttributionReadOnly,
  attributionSnapshotRefresher = refreshAttributionSnapshotReadOnly,
  mondaySnapshotRefresher = refreshMondaySalesSnapshotReadOnly,
  mondaySnapshotCollector = collectMondaySnapshotReadOnly,
  claudeResponseInspector = inspectClaudeJudgmentResponses,
  brownWorkerRunner,
  brownHandoffWriter = persistBrownMorningHandoff,
  completionClock = () => new Date(),

} = {}) {
  const config = await morningStage('config', async () => JSON.parse(await readFile(configPath, 'utf8')));
  const vault = await morningStage('vault', async () => {
    const value = await prepareVault(config, { createMissing: true });
    if (value.status !== 'READY') throw new Error(`Vault validation failed: ${value.status} (${value.reason})`);
    return value;
  });
  const mondayLiveRefreshConfigured = config.connections?.monday?.connected === true
    && config.connections?.monday?.liveVerified === true
    && config.connections?.monday?.localBridge?.enabled === true;
  const mondayLiveRefresh = mondayLiveRefreshConfigured
    ? await morningStage('monday-refresh', () => mondaySnapshotRefresher({ configPath, now: new Date(now ?? Date.now()) }))
    : null;
  if (mondayLiveRefresh && mondayLiveRefresh.mode !== 'LIVE_READ_ONLY_LOCAL_REFRESH') {
    await morningStage('monday-refresh', () => { throw new Error('Monday live refresh failed closed'); });
  }
  const mondaySnapshotConfigured = typeof config.connections?.monday?.snapshotFile === 'string'
    && config.connections.monday.snapshotFile.trim() !== '';
  const mondaySnapshotReadOnly = mondaySnapshotConfigured
    ? await morningStage('monday-snapshot', () => mondaySnapshotCollector({ configPath, now: new Date(now ?? Date.now()) }))
    : null;
  if (mondaySnapshotReadOnly
    && mondaySnapshotReadOnly.connection?.status !== 'LOCAL_SNAPSHOT_READ_ONLY') {
    await morningStage('monday-snapshot', () => { throw new Error('Monday aggregate snapshot verification failed closed'); });
  }
  const googleAdsConfigured = config.connections?.googleAds?.connected === true
    && config.connections?.googleAds?.liveVerified === true;
  const googleAdsReadOnly = googleAdsConfigured
    ? await morningStage('google-ads', () => googleAdsCollector({ configPath, now: new Date(now ?? Date.now()) }))
    : null;
  if (googleAdsReadOnly && googleAdsReadOnly.connection?.status !== 'CONNECTED_READ_ONLY') {
    await morningStage('google-ads', () => { throw new Error('Google Ads live-read verification failed closed'); });
  }
  // Meta is outside Shark's scope, even on hosts with legacy connected flags.
  const metaAdsReadOnly = null;
  const paidMediaBudgetGuard = evaluatePaidMediaBudgetGuard({
    policy: config.paidMediaBudget,
    googleAdsReadOnly,
    metaAdsReadOnly,
    now: new Date(now ?? Date.now()),
  });
  const attributionConfigured = config.connections?.attribution?.connected === true
    && config.connections?.attribution?.sourceVerified === true;
  const attributionLiveRefresh = attributionConfigured && mondayLiveRefreshConfigured
    ? await morningStage('attribution-refresh', () => attributionSnapshotRefresher({ configPath, now: new Date(now ?? Date.now()) }))
    : null;
  if (attributionLiveRefresh && attributionLiveRefresh.mode !== 'LIVE_READ_ONLY_LOCAL_EXPORT') {
    await morningStage('attribution-refresh', () => { throw new Error('Attribution live refresh failed closed'); });
  }
  const attributionReadOnly = attributionConfigured
    ? await morningStage('attribution', () => attributionCollector({ configPath, now: new Date(now ?? Date.now()) }))
    : null;
  if (attributionReadOnly && attributionReadOnly.connection?.status !== 'LOCAL_SNAPSHOT_READ_ONLY') {
    await morningStage('attribution', () => { throw new Error('Attribution read-only verification failed closed'); });
  }
  const mayaHandshake = await morningStage('maya-handshake', () => respondToMayaSystemTests({
    configPath,
    now: new Date(now ?? Date.now()),
  }));
  const mayaConnection = mayaHandshake.connection;
  const result = orchestrateSalesSystem({
    mondayBoardId: config.mondayBoardId,
    availableSkills: config.availableSkills,
    capacity: {
      plansToProposalBusinessDays: null,
      plansToProposalMaxBusinessDays: config.capacity?.plansToProposalMaxBusinessDays,
      qualifiedLeadResponseBusinessHours: null,
      responseSlaMaxBusinessHours: config.capacity?.responseSlaMaxBusinessHours,
      activeUnownedLeads: mondaySnapshotReadOnly?.counts?.activeUnowned
        ?? mondaySnapshotReadOnly?.counts?.noOwner
        ?? null,
      unownedLeadThreshold: config.capacity?.activeUnownedLeadThreshold,
      followupBacklogCount: mondaySnapshotReadOnly
        ? mondaySnapshotReadOnly.counts.noNextAction + mondaySnapshotReadOnly.counts.overdue
        : null,
      followupBacklogThreshold: config.capacity?.followupBacklogThreshold,
      criticalUnattendedServiceCount: null,
      criticalUnattendedServiceThreshold: config.capacity?.criticalUnattendedServiceThreshold,
    },
    connections: config.connections,
    baseline: config.baseline,
    mayaStack: config.mayaStack,
    attributionConnection: attributionReadOnly?.connection,
    mayaConnection,
    vault,
  });
  const runtimeResult = { ...result, mondayLiveRefresh, mondaySnapshotReadOnly, attributionLiveRefresh };

  const artifacts = await morningStage('persist-artifacts', () => persistMorningArtifacts(config, runtimeResult, vault, { now }));
  const claudeJudgment = await morningStage('claude-response', () => claudeResponseInspector({
    configPath,
    expectedCorrelationId: artifacts.requestId,
    now: new Date(now ?? Date.now()),
  }));

  // Reuse the current morning task. Disabled unless installed and opted in.
  const brownWorkers = config.brownWorkers?.enabled === true
    ? await morningStage('brown-workers', async () => {
        const runner = brownWorkerRunner ?? (await import('../../ai-marketing-manager/scripts/worker-cycle.mjs')).runBrownWorkerCycle;
        return runner({ configPath, now: new Date(now ?? Date.now()), trigger: 'existing_morning_runtime' });
      }) : null;

  // Publish the actual completed cycle, not the pre-worker operational brief.
  // This is a private handoff for the existing control task, not a user receipt.
  const brownHandoff = brownWorkers ? await morningStage('brown-handoff', async () => {
    const completedAt = new Date(completionClock());
    const existingPipeline = await readBrownExistingPipeline({ config, mondayLiveRefresh, now: completedAt });
    return brownHandoffWriter({ config, brownWorkers, existingPipeline, now: completedAt });
  }) : null;

  // This managed job retains its read-only telemetry contract. Review an
  // owner-pinned batch automatically, but do not execute writes here.
  let boundedCrmReview = { status: 'WRITER_NOT_COMMISSIONED', writes: 0 };
  if (config.boundedCrmWriter?.enabled === true) {
    try {
      boundedCrmReview = config.boundedCrmWriter.batchPath
        ? await runApprovedWriter({ configPath, batchPath: config.boundedCrmWriter.batchPath, apply: false, now: new Date(completionClock()) })
        : { status: 'APPROVED_BATCH_REQUIRED', writes: 0 };
    } catch (error) {
      boundedCrmReview = { status: 'REVIEW_BLOCKED', reason: /^[A-Z_]+$/.test(error.message) ? error.message : 'WRITER_PREVIEW_FAILED', writes: 0 };
    }
  }
  return {
    job: 'morning-run',
    brownWorkers,
    brownHandoff,
    boundedCrmReview,
    scheduledLocalTime: config.schedule?.morningCollectLocalTime ?? '06:00',
    runtimeRoot: config.runtimeRoot,
    ...runtimeResult,
    googleAdsReadOnly,
    metaAdsReadOnly,
    paidMediaBudgetGuard,
    attributionReadOnly,
    mayaHandshake,
    mayaConnection,
    claudeJudgment,
    artifacts,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await runMorningDryRun(parseArgs(process.argv.slice(2)));
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
