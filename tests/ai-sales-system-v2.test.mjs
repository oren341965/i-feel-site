import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { runEveningCloseDryRun } from '../.claude/skills/ai-sales-manager/scripts/evening-close.mjs';
import { runMorningDryRun } from '../.claude/skills/ai-sales-manager/scripts/morning-run.mjs';
import {
  DAILY_BRIEF_SECTIONS,
  GOOGLE_ADS_AUDIT_CHECKS,
  IMMEDIATE_OPTIMIZATION_RECOMMENDATIONS,
  MAYA_PLANS_FOLLOWUP_RESULTS,
  MAYA_PLANS_FOLLOWUP_STATUSES,
  META_ADS_AUDIT_CHECKS,
  ORCHESTRATED_COMPONENTS,
  WEEKLY_VIDEO_UPDATE_ROUTES,
  authorizeOperation,
  createJudgmentRequest,
  evaluateCapacity,
  evaluateJudgmentResponse,
  evaluateLiveConnection,
  evaluateMayaPlansFollowup,
  planWeeklyVideoCustomerUpdate,
  findForbiddenDataKeys,
  mergeAttribution,
  orchestrateSalesSystem,
  validateBusMessage,
} from '../.claude/skills/ai-sales-manager/scripts/orchestrate-sales-system.mjs';
import {
  VAULT_RELATIVE_FOLDERS,
  buildMorningJudgmentRequest,
  prepareVault,
} from '../.claude/skills/ai-sales-manager/scripts/vault-runtime.mjs';

const REPO = resolve(import.meta.dirname, '..');
const NOW = '2026-08-21T06:10:00.000Z';
let fixtureCounter = 0;

async function createVaultRuntimeFixture(t, options = {}) {
  fixtureCounter += 1;
  const root = resolve(REPO, `.ai-manager-data/vault-v1-test-${process.pid}-${fixtureCounter}`);
  const runtimeRoot = join(root, 'runtime');
  const vaultRoot = join(root, 'vault');
  await mkdir(vaultRoot, { recursive: true });
  if (options.withObsidian !== false) await mkdir(join(vaultRoot, '.obsidian'), { recursive: true });
  await mkdir(join(runtimeRoot, 'config'), { recursive: true });
  const config = JSON.parse(await readFile(resolve(
    REPO,
    '.claude/skills/ai-sales-manager/runtime/config.example.json',
  ), 'utf8'));
  config.runtimeRoot = runtimeRoot;
  config.VAULT_ROOT = vaultRoot;
  const configPath = join(runtimeRoot, 'config', 'config.json');
  await writeFile(configPath, JSON.stringify(config), 'utf8');
  t.after(async () => {
    const privateRoot = resolve(REPO, '.ai-manager-data');
    if (!root.startsWith(`${privateRoot}\\`) && !root.startsWith(`${privateRoot}/`)) {
      throw new Error('unsafe Vault fixture cleanup path');
    }
    await rm(root, { recursive: true, force: true });
  });
  return { config, configPath, root, runtimeRoot, vaultRoot };
}

function busMessage(overrides = {}) {
  return {
    id: 'message-0001',
    schemaVersion: 1,
    createdAt: '2026-08-21T06:00:00.000Z',
    source: 'codex',
    target: 'claude',
    type: 'judgment_request',
    payload: {
      caseReference: 'monday-item-123',
      question: 'Which revenue engine best fits the bounded facts?',
      facts: ['Source category is unknown', 'Planning stage was supplied'],
      approvalRequired: true,
      approvalStatus: 'pending',
    },
    ...overrides,
  };
}

test('v2 orchestration keeps the existing manager as parent and includes every required domain', () => {
  const availableSkills = ORCHESTRATED_COMPONENTS.map(({ name }) => name);
  const result = orchestrateSalesSystem({ availableSkills });

  assert.equal(result.mode, 'DRY_RUN');
  assert.equal(result.maturity, 0);
  assert.equal(result.components.find(({ name }) => name === 'ai-sales-manager').role, 'orchestrator');
  assert.equal(result.components.every(({ status }) => status !== 'MISSING_LOCAL'), true);
  assert.equal(result.components.some(({ name }) => name === 'maya-agent'), false);
  assert.equal(result.maya.standaloneMayaAgentSkillCreated, false);
  assert.deepEqual(result.dailyBriefSections, [...DAILY_BRIEF_SECTIONS]);
  for (const section of [
    'google_ads', 'meta_ads', 'daily_website_improvement', 'daily_seo',
    'ai_discovery', 'newsletter_growth',
    'project_video_and_social_reuse', 'maya_and_plans', 'referral_opportunities',
    'existing_customer_revenue', 'service_quality_signals', 'project_handoff_and_closeout',
  ]) assert.equal(result.dailyBriefSections.includes(section), true, section);
});

test('Google requires verification and Meta stays excluded from Shark', () => {
  assert.equal(evaluateLiveConnection().status, 'CONNECTION_MISSING');
  assert.equal(evaluateLiveConnection({ connected: true, liveVerified: false }).status, 'CONNECTION_MISSING');
  assert.equal(evaluateLiveConnection({ connected: true, liveVerified: true }).status, 'CONNECTED_READ_ONLY');

  const result = orchestrateSalesSystem();
  assert.equal(result.connections.googleAds.status, 'CONNECTION_MISSING');
  assert.equal(result.connections.metaAds.status, 'EXCLUDED_BY_OWNER_TEMPORARY');
  assert.equal(result.connections.googleAds.accountId, '251-497-1872');
  assert.deepEqual(result.connections.googleAds.auditChecks, [...GOOGLE_ADS_AUDIT_CHECKS]);
  assert.deepEqual(result.connections.metaAds.auditChecks, []);
  assert.equal(result.connections.googleAds.historicalReference.referenceOnly, true);
});

test('maturity 0 blocks all protected external operations', () => {
  const capacity = evaluateCapacity({
    plansToProposalBusinessDays: 2,
    activeUnownedLeads: 1,
    unownedLeadThreshold: 5,
  });
  for (const operation of [
    { externalWrite: true },
    { irreversible: true },
    { budgetChange: true },
    { mondayMutation: true },
  ]) {
    assert.deepEqual(authorizeOperation(operation, { maturity: 0, capacity }), {
      allowed: false,
      status: 'MATURITY_0_DRY_RUN',
    });
  }
});

test('capacity blocks budget growth for delay or too many unowned leads', () => {
  const delayed = evaluateCapacity({ plansToProposalBusinessDays: 8, activeUnownedLeads: 0 });
  assert.equal(delayed.status, 'CAPACITY_BLOCKED');
  assert.equal(delayed.budgetGrowthAllowed, false);

  const unowned = evaluateCapacity({
    plansToProposalBusinessDays: 2,
    activeUnownedLeads: 6,
    unownedLeadThreshold: 5,
  });
  assert.equal(unowned.status, 'CAPACITY_BLOCKED');
  assert.equal(unowned.budgetGrowthAllowed, false);
});

test('missing capacity threshold X is never guessed and forbids budget growth', () => {
  const capacity = evaluateCapacity({ plansToProposalBusinessDays: 2, activeUnownedLeads: 1 });
  assert.equal(capacity.status, 'CAPACITY_THRESHOLD_MISSING');
  assert.equal(capacity.thresholdMissing, true);
  assert.equal(capacity.budgetGrowthAllowed, false);
  assert.equal('guessedThreshold' in capacity, false);
});

test('capacity stop rule covers operational backlog and untrusted evidence', () => {
  const result = evaluateCapacity({
    activeUnownedLeads: 0,
    unownedLeadThreshold: 5,
    plansToProposalBusinessDays: 2,
    followupBacklogExceeded: true,
    attributionTrusted: false,
  });
  assert.equal(result.status, 'CAPACITY_BLOCKED');
  assert.equal(result.budgetGrowthAllowed, false);
  assert.equal(result.reasons.includes('FOLLOWUP_BACKLOG_OVER_CAPACITY'), true);
  assert.equal(result.reasons.includes('ATTRIBUTION_NOT_TRUSTED'), true);
});

test('approved numeric SLA, backlog and service limits block on an observed breach', () => {
  const result = evaluateCapacity({
    plansToProposalBusinessDays: 7,
    plansToProposalMaxBusinessDays: 7,
    qualifiedLeadResponseBusinessHours: 5,
    responseSlaMaxBusinessHours: 4,
    activeUnownedLeads: 5,
    unownedLeadThreshold: 5,
    followupBacklogCount: 21,
    followupBacklogThreshold: 20,
    criticalUnattendedServiceCount: 1,
    criticalUnattendedServiceThreshold: 0,
  });
  assert.equal(result.status, 'CAPACITY_BLOCKED');
  assert.ok(result.reasons.includes('QUALIFIED_LEAD_RESPONSE_SLA_BREACHED'));
  assert.ok(result.reasons.includes('FOLLOWUP_BACKLOG_OVER_CAPACITY'));
  assert.ok(result.reasons.includes('SERVICE_BACKLOG_RISK'));
});

test('Monday remains read-only and structurally untouched', () => {
  const result = orchestrateSalesSystem({
    mondayBoardId: '2732725332',
    requestedMondayStructuralChange: true,
  });
  assert.equal(result.monday.boardId, '2732725332');
  assert.equal(result.monday.structuralChangesAllowed, false);
  assert.equal(result.monday.enrichmentStoredExternally, true);
  assert.equal(result.preRunChecks.passed, false);
  assert.equal(result.preRunChecks.issues.includes('MONDAY_STRUCTURE_CHANGE_FORBIDDEN'), true);
});

test('attribution preserves first and last touch, human referrer, gclid and fbclid', () => {
  const merged = mergeAttribution({
    monday_item_id: '123',
    how_did_you_hear: 'architect referral',
    first_touch: 'referral',
    last_touch: 'organic',
    referrer: 'architect-network',
    gclid: 'gclid-first',
  }, {
    monday_item_id: '123',
    first_touch: 'meta',
    last_touch: 'meta-retargeting',
    referrer: 'facebook.com',
    gclid: '',
    fbclid: 'fbclid-later',
    utm_campaign: 'retargeting',
  });

  assert.equal(merged.first_touch, 'referral');
  assert.equal(merged.last_touch, 'meta-retargeting');
  assert.equal(merged.how_did_you_hear, 'architect referral');
  assert.equal(merged.referrer, 'architect-network');
  assert.equal(merged.gclid, 'gclid-first');
  assert.equal(merged.fbclid, 'fbclid-later');
});

test('Vault file bridge rejects duplicate and stale messages', () => {
  assert.equal(validateBusMessage(busMessage(), {
    now: NOW,
    seenIds: ['message-0001'],
  }).status, 'BUS_MESSAGE_DUPLICATE');

  assert.equal(validateBusMessage(busMessage({
    id: 'message-stale',
    createdAt: '2026-08-18T06:00:00.000Z',
  }), { now: NOW, maxAgeMinutes: 60 }).status, 'BUS_MESSAGE_STALE');

  assert.equal(validateBusMessage(busMessage(), { now: NOW }).status, 'BUS_MESSAGE_ACCEPTED');

  const runtimeResult = orchestrateSalesSystem();
  const runtimeMessage = buildMorningJudgmentRequest(runtimeResult, { now: '2026-08-20T06:00:00.000Z' });
  assert.equal(validateBusMessage(runtimeMessage, { now: '2026-08-21T07:00:00.000Z' }).status, 'BUS_MESSAGE_STALE');
});

test('approval-required operations cannot execute without approval', () => {
  const denied = authorizeOperation({ approvalRequired: true, approvalStatus: 'pending' }, {
    maturity: 1,
    capacity: { budgetGrowthAllowed: true },
  });
  assert.deepEqual(denied, { allowed: false, status: 'APPROVAL_REQUIRED' });

  const orchestrated = orchestrateSalesSystem({
    requestedOperations: [{ id: 'send-proposal', approvalRequired: true, approvalStatus: 'pending' }],
  });
  assert.deepEqual(orchestrated.operationDecisions[0], {
    id: 'send-proposal', allowed: false, status: 'APPROVAL_REQUIRED',
  });
});

test('daily website improvement is an explicit sales orchestration engine and NO_CHANGE is valid', () => {
  const result = orchestrateSalesSystem();
  assert.equal(result.dailyWebsiteImprovement.included, true);
  assert.equal(result.dailyWebsiteImprovement.resultContract, 'ONE_EVIDENCE_BACKED_IMPROVEMENT_OR_NO_CHANGE');
  assert.equal(result.dailyWebsiteImprovement.acceptedSalesFeedback.includes('qualified_lead_pages'), true);
  assert.equal(result.dailyWebsiteImprovement.acceptedSalesFeedback.includes('content_gaps'), true);
  assert.equal(result.dailyWebsiteImprovement.acceptedSalesFeedback.includes('ai_referral_leads'), true);
  assert.equal(result.dailyWebsiteImprovement.acceptedSalesFeedback.includes('newsletter_opt_in_rate'), true);
  assert.equal(result.dailyWebsiteImprovement.workers.includes('daily-seo-crawl'), true);
  assert.equal(result.dailyWebsiteImprovement.automaticPublishAllowed, false);
  assert.equal(result.aiDiscovery.automaticOutreachAllowed, false);
  assert.equal(result.newsletterGrowth.sendAllowed, false);
});

test('weekly project-video update routes each video to Maya and a consent-eligible rotating audience', () => {
  const bms = planWeeklyVideoCustomerUpdate({
    category: 'BMS',
    siteUrl: 'https://i-feel.co.il/video/',
  });
  assert.equal(bms.status, 'DRAFT_REQUIRED');
  assert.equal(bms.owner, 'maya-email-maintenance');
  assert.deepEqual(bms.audiences, [...WEEKLY_VIDEO_UPDATE_ROUTES.BMS]);
  assert.deepEqual(bms.allowedMailingPermissions, [
    'explicit-consent', 'customer-exception-documented',
  ]);
  assert.equal(bms.cadence, 'WEEKLY_ROTATING_RECIPIENT_COHORT');
  assert.equal(bms.approvalRequired, true);
  assert.equal(bms.sendAllowed, false);

  assert.deepEqual(
    planWeeklyVideoCustomerUpdate({ category: 'MULTIFAMILY', youtubeUrl: 'https://youtu.be/example' }).audiences,
    [...WEEKLY_VIDEO_UPDATE_ROUTES.MULTIFAMILY],
  );
  assert.deepEqual(
    planWeeklyVideoCustomerUpdate({ category: 'VILLA', siteUrl: 'https://i-feel.co.il/video/' }).audiences,
    ['architects'],
  );

  const result = orchestrateSalesSystem({
    weeklyVideoCustomerUpdate: { category: 'VILLA', siteUrl: 'https://i-feel.co.il/video/' },
  });
  assert.equal(result.weeklyVideoCustomerUpdate.status, 'DRAFT_REQUIRED');
  assert.equal(result.weeklyVideoCustomerUpdate.draftOnly, true);
});

test('every plans-stage item belongs to Maya follow-up until result, next action and completeness are current', () => {
  for (const status of MAYA_PLANS_FOLLOWUP_STATUSES) {
    const evaluation = evaluateMayaPlansFollowup({ status });
    assert.equal(evaluation.required, true, status);
    assert.equal(evaluation.status, 'MAYA_FOLLOWUP_REQUIRED', status);
    assert.equal(evaluation.issues.includes('NEXT_ACTION_MISSING'), true, status);
    assert.equal(evaluation.issues.includes('FOLLOWUP_RESULT_MISSING'), true, status);
  }

  const received = evaluateMayaPlansFollowup({
    status: '4. קבלת תכניות',
    nextAction: '2026-08-24T20:59:59.999Z',
    followupResult: 'PLANS_RECEIVED',
  });
  assert.equal(received.issues.includes('PLANS_COMPLETENESS_NOT_CHECKED'), true);

  const current = evaluateMayaPlansFollowup({
    status: '4. קבלת תכניות',
    nextAction: '2026-08-24T20:59:59.999Z',
    followupResult: 'PLANS_RECEIVED',
    plansCompletenessChecked: true,
  });
  assert.equal(current.status, 'FOLLOWUP_CURRENT');
  assert.deepEqual(current.issues, []);
  assert.equal(current.externalSendAllowed, false);
  assert.equal(current.mondayWriteAllowed, false);

  assert.deepEqual(
    evaluateMayaPlansFollowup({ status: '6. תיאום פגישה עם הלקוח' }),
    { required: false, status: 'NOT_IN_PLANS_FOLLOWUP_STAGE' },
  );

  const result = orchestrateSalesSystem();
  assert.equal(result.mayaPlansFollowup.mandatory, true);
  assert.deepEqual(result.mayaPlansFollowup.trackedStatuses, [...MAYA_PLANS_FOLLOWUP_STATUSES]);
  assert.deepEqual(result.mayaPlansFollowup.allowedResults, [...MAYA_PLANS_FOLLOWUP_RESULTS]);
  assert.equal(result.mayaPlansFollowup.includeEveryMatchingOpenItem, true);
});

test('90-day baseline permits immediate waste recommendations but never automatic scaling', () => {
  const result = orchestrateSalesSystem({ baseline: { startedOn: '2026-08-21' } });
  assert.equal(result.baseline.startedOn, '2026-08-21');
  assert.equal(result.baseline.durationDays, 90);
  assert.equal(result.baseline.automaticScalingAllowed, false);
  assert.deepEqual(result.baseline.immediateRecommendationsAllowed, [
    ...IMMEDIATE_OPTIMIZATION_RECOMMENDATIONS,
  ]);
  assert.equal(result.paidMediaPolicy.mayRecommendClearWasteNow, true);
  assert.equal(result.paidMediaPolicy.mayRecommendTrackingRepairNow, true);
  assert.equal(result.paidMediaPolicy.mayRecommendNegativeKeywordsNow, true);
  assert.equal(result.paidMediaPolicy.platformWritesAllowed, false);
});

test('component registry has no duplicate skill and introduces only the three approved skills', () => {
  const names = ORCHESTRATED_COMPONENTS.map(({ name }) => name);
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(
    ORCHESTRATED_COMPONENTS.filter(({ ownership }) => ownership === 'new-required').map(({ name }) => name),
    ['google-ads-manager', 'meta-ads-manager', 'lead-attribution-feedback'],
  );
  assert.equal(
    ORCHESTRATED_COMPONENTS.find(({ name }) => name === 'ai-sales-manager').ownership,
    'existing-local',
  );

  const result = orchestrateSalesSystem({ availableSkills: ['ai-sales-manager'] });
  assert.equal(result.components.find(({ name }) => name === 'service-revenue-audit').status, 'MISSING_LOCAL');
});

test('bus messages and runtime examples reject or omit secrets and raw PII', async () => {
  const forbiddenMessage = busMessage({
    id: 'message-pii',
    payload: { phone: 'synthetic', approvalRequired: false, approvalStatus: 'not_required' },
  });
  assert.equal(validateBusMessage(forbiddenMessage, { now: NOW }).status, 'BUS_MESSAGE_FORBIDDEN_DATA');
  const piiInFacts = busMessage({
    id: 'message-pii-facts',
    payload: {
      facts: ['Contact synthetic@example.invalid or 050-123-4567'],
      approvalRequired: false,
      approvalStatus: 'not_required',
    },
  });
  assert.equal(validateBusMessage(piiInFacts, { now: NOW }).status, 'BUS_MESSAGE_FORBIDDEN_DATA');

  const config = JSON.parse(await readFile(resolve(
    REPO,
    '.claude/skills/ai-sales-manager/runtime/config.example.json',
  ), 'utf8'));
  assert.deepEqual(findForbiddenDataKeys(config), []);
  const configText = JSON.stringify(config).toLowerCase();
  for (const forbidden of ['client_secret', 'access_token', 'password', 'customer@example']) {
    assert.equal(configText.includes(forbidden), false, forbidden);
  }

  const result = orchestrateSalesSystem({ customerName: 'Synthetic Customer', email: 'synthetic@example.invalid' });
  const resultText = JSON.stringify(result);
  assert.equal(resultText.includes('Synthetic Customer'), false);
  assert.equal(resultText.includes('synthetic@example.invalid'), false);
});

test('morning runtime activates the Vault, writes bounded artifacts, and stays dry-run only', async (t) => {
  const fixture = await createVaultRuntimeFixture(t);
  const morning = await runMorningDryRun({ configPath: fixture.configPath, now: NOW });
  assert.equal(morning.mode, 'DRY_RUN');
  assert.equal(morning.vault.status, 'READY');
  assert.equal(morning.vault.root, fixture.vaultRoot);
  assert.equal(morning.vault.obsidianDetected, true);
  assert.equal(morning.vault.busReady, true);
  assert.equal(morning.vault.writable, true);
  assert.equal(morning.vault.foldersChecked.length, VAULT_RELATIVE_FOLDERS.length);
  assert.equal(morning.postRunSelfCheck.externalActionsPerformed, false);
  assert.equal(morning.connections.googleAds.status, 'CONNECTION_MISSING');
  assert.equal(morning.connections.metaAds.status, 'EXCLUDED_BY_OWNER_TEMPORARY');
  assert.equal(morning.googleAdsReadOnly, null);
  assert.equal(morning.metaAdsReadOnly, null);
  assert.equal(morning.attributionReadOnly, null);
  assert.equal(morning.attribution.status, 'CONNECTION_MISSING');
  assert.equal(morning.mayaConnection.status, 'NOT_STARTED');
  assert.equal(morning.maya.status, 'NOT_STARTED');
  assert.equal(morning.claudeJudgment.status, 'WAITING_FOR_CLAUDE');
  assert.equal(morning.claudeJudgment.safety.executionAllowed, false);

  const state = JSON.parse(await readFile(morning.artifacts.stateFile, 'utf8'));
  assert.equal(state.schema_version, 1);
  assert.equal(state.vault_status, 'READY');
  assert.equal(state.attribution_status, 'CONNECTION_MISSING');
  assert.equal(state.automatic_scaling_allowed, false);
  assert.equal(state.baseline_duration_days, 90);
  assert.equal(state.last_request_id, 'morning-sales-judgment-2026-08-21');
  const log = JSON.parse(await readFile(morning.artifacts.logFile, 'utf8'));
  assert.equal(log.protected_actions.monday_write, false);
  assert.equal(log.protected_actions.external_send, false);
  assert.equal(log.protected_actions.google_meta_write, false);
  assert.equal(log.protected_actions.automatic_scaling, false);
  const brief = await readFile(morning.artifacts.dailyOrenBriefFile, 'utf8');
  assert.match(brief, /בריף אורן/);
  assert.match(brief, /scaling אוטומטי חסום/);
  assert.match(brief, /daily-seo-crawl/);
  const request = JSON.parse(await readFile(morning.artifacts.toClaudeFile, 'utf8'));
  assert.deepEqual({
    schema_version: request.schema_version,
    source: request.source,
    type: request.type,
    dry_run: request.dry_run,
    approval_required: request.approval_required,
    max_age_hours: request.max_age_hours,
  }, {
    schema_version: 1,
    source: 'codex',
    type: 'MORNING_SALES_JUDGMENT_REQUEST',
    dry_run: true,
    approval_required: false,
    max_age_hours: 24,
  });
  assert.deepEqual(request.payload.judgment_items, []);

  const repeated = await runMorningDryRun({ configPath: fixture.configPath, now: NOW });
  assert.equal(repeated.artifacts.busFileCreated, false);
  assert.equal(repeated.artifacts.idempotentReuse, true);
  assert.equal((await readdir(join(fixture.vaultRoot, 'AI-Sales', '_bus', 'to-claude'))).length, 1);

  const evening = runEveningCloseDryRun({ processedMessageIds: ['message-0001'] });
  assert.equal(evening.mode, 'DRY_RUN');
  assert.equal(evening.stateWritePerformed, false);
  assert.equal(evening.archivePerformed, false);
  assert.equal(evening.vaultSnapshotWritten, false);
});

test('morning runtime excludes failing Meta even with legacy connected flags and keeps writes blocked', async (t) => {
  const fixture = await createVaultRuntimeFixture(t);
  fixture.config.connections.metaAds.connected = true;
  fixture.config.connections.metaAds.liveVerified = true;
  fixture.config.connections.metaAds.readOnly = true;
  await writeFile(fixture.configPath, JSON.stringify(fixture.config), 'utf8');
  let collectorCalls = 0;
  const morning = await runMorningDryRun({
    configPath: fixture.configPath,
    now: NOW,
    metaAdsCollector: async () => {
      collectorCalls += 1;
      throw new Error('Meta unavailable: must not stop Shark');
    },
  });
  assert.equal(collectorCalls, 0);
  assert.equal(morning.connections.metaAds.status, 'EXCLUDED_BY_OWNER_TEMPORARY');
  assert.equal(morning.metaAdsReadOnly, null);
  assert.equal(fixture.config.connections.metaAds.connected, true);
  assert.equal(morning.postRunSelfCheck.externalActionsPerformed, false);
  assert.equal(morning.postRunSelfCheck.budgetChangesPerformed, false);
});

test('morning runtime includes verified Google Ads live-read evidence and keeps writes blocked', async (t) => {
  const fixture = await createVaultRuntimeFixture(t);
  fixture.config.connections.googleAds.connected = true;
  fixture.config.connections.googleAds.liveVerified = true;
  fixture.config.connections.googleAds.readOnly = true;
  await writeFile(fixture.configPath, JSON.stringify(fixture.config), 'utf8');
  let collectorCalls = 0;
  const morning = await runMorningDryRun({
    configPath: fixture.configPath,
    now: NOW,
    googleAdsCollector: async ({ configPath, now }) => {
      collectorCalls += 1;
      assert.equal(configPath, fixture.configPath);
      assert.equal(now.toISOString(), NOW);
      return {
        mode: 'READ_ONLY',
        connection: { status: 'CONNECTED_READ_ONLY', accountId: '2514971872' },
        account: { currencyCode: 'ILS', metrics: { spend: 12.5, conversions: 2 } },
        campaigns: [],
        searchTerms: [],
        safety: { mutationMethodsAvailable: false, platformWrites: 0, budgetChanges: 0 },
      };
    },
  });
  assert.equal(collectorCalls, 1);
  assert.equal(morning.connections.googleAds.status, 'CONNECTED_READ_ONLY');
  assert.equal(morning.googleAdsReadOnly.account.metrics.spend, 12.5);
  assert.equal(morning.maya.externalActionsAllowed, false);
  assert.equal(morning.postRunSelfCheck.externalActionsPerformed, false);
  assert.equal(morning.postRunSelfCheck.budgetChangesPerformed, false);
});

test('Vault validation reports MISSING or INVALID before writing', async (t) => {
  const missingRoot = resolve(REPO, `.ai-manager-data/missing-vault-${process.pid}-${Date.now()}`);
  const missing = await prepareVault({ VAULT_ROOT: missingRoot });
  assert.equal(missing.status, 'MISSING');
  assert.equal(missing.foldersCreated.length, 0);

  const fixture = await createVaultRuntimeFixture(t, { withObsidian: false });
  const invalid = await prepareVault(fixture.config);
  assert.equal(invalid.status, 'INVALID');
  assert.equal(invalid.reason, 'OBSIDIAN_MARKER_NOT_FOUND');
  assert.equal(invalid.foldersCreated.length, 0);
});

test('Claude phase A stays file-based with approval gating and no direct API', () => {
  const result = orchestrateSalesSystem();
  assert.equal(result.claudeBridge.phase, 'FILE_BRIDGE');
  assert.equal(result.claudeBridge.directApiEnabled, false);
  assert.equal(result.claudeBridge.approvalRule, 'EXECUTE_ONLY_WHEN_NOT_REQUIRED_OR_APPROVED');

  const request = createJudgmentRequest({
    id: 'judgment-0001',
    createdAt: NOW,
    caseReference: 'monday-item-123',
    question: 'Is this bounded case qualified?',
    facts: ['Synthetic aggregate fact'],
    approvalRequired: true,
  });
  assert.equal(request.type, 'judgment_request');
  assert.equal(request.payload.approvalStatus, 'pending');

  const pendingResponse = {
    ...busMessage({
      id: 'judgment-response-0001',
      source: 'claude',
      target: 'codex',
      type: 'judgment_response',
      correlationId: 'judgment-0001',
    }),
    payload: {
      decision: 'Synthetic recommendation',
      confidence: 0.8,
      approvalRequired: true,
      approvalStatus: 'pending',
    },
  };
  assert.deepEqual(evaluateJudgmentResponse(pendingResponse, {
    now: NOW,
    expectedCorrelationId: 'judgment-0001',
  }), { accepted: true, executable: false, status: 'APPROVAL_REQUIRED' });

  pendingResponse.payload.approvalStatus = 'approved';
  assert.deepEqual(evaluateJudgmentResponse(pendingResponse, {
    now: NOW,
    expectedCorrelationId: 'judgment-0001',
  }), { accepted: true, executable: true, status: 'JUDGMENT_RESPONSE_READY' });
});

test('sales manager entrypoint is a bounded router with explicit authority and lifecycle contracts', async () => {
  const skillRoot = resolve(REPO, '.claude/skills/ai-sales-manager');
  const router = await readFile(resolve(skillRoot, 'SKILL.md'), 'utf8');
  const references = [
    'architecture.md',
    'roles-and-authority.md',
    'component-lifecycle.md',
    'safety-and-approvals.md',
    'phase-1-audit.md',
    'validation-and-handoff.md',
  ];

  assert.ok(router.replace(/\r\n/g, '\n').length < 7000, 'SKILL.md must stay a concise router');
  for (const reference of references) {
    assert.match(router, new RegExp(`references/${reference.replaceAll('.', '\\.')}`));
    await readFile(resolve(skillRoot, 'references', reference), 'utf8');
  }

  const roles = await readFile(resolve(skillRoot, 'references/roles-and-authority.md'), 'utf8');
  for (const role of ['Oren', 'Maya', 'Claude', 'Monday', 'Vault', 'GitHub']) {
    assert.match(roles, new RegExp(`## ${role}`));
  }

  const lifecycle = await readFile(resolve(skillRoot, 'references/component-lifecycle.md'), 'utf8');
  for (const decision of ['## KEEP', '## REWRITE', '## RETIRE', '## DEFER']) {
    assert.match(lifecycle, new RegExp(decision));
  }
  assert.match(lifecycle, /`customer-payment-collection` \| DEFER/);
});

test('existing morning task opts Brown workers in and hands off only completed results with gates retained',async(t)=>{
 const fixture=await createVaultRuntimeFixture(t);let calls=0;const order=[];
 const runner=async args=>{calls++;assert.equal(args.configPath,fixture.configPath);assert.equal(args.trigger,'existing_morning_runtime');return {status:'CYCLE_RECONCILED',reportedResults:14,verifiedAutonomous:0};};
 const completedAt=new Date(new Date(NOW).getTime()+10*60000);
 const handoff=async args=>{order.push('handoff');assert.equal(calls,1);assert.equal(args.brownWorkers.reportedResults,14);assert.equal(args.config.VAULT_ROOT,fixture.config.VAULT_ROOT);assert.equal(args.now.toISOString(),completedAt.toISOString());return {status:'READY_FOR_EXISTING_CONTROL',deliveryStatus:'LOCAL_VAULT_ONLY_NOT_USER_RECEIPT'};};
 const disabled=await runMorningDryRun({configPath:fixture.configPath,now:NOW,brownWorkerRunner:runner,brownHandoffWriter:handoff});
 assert.equal(disabled.brownWorkers,null);assert.equal(disabled.brownHandoff,null);assert.equal(calls,0);assert.deepEqual(order,[]);
 fixture.config.brownWorkers={enabled:true,mode:'report_only'};
 await writeFile(fixture.configPath,JSON.stringify(fixture.config),'utf8');
 const enabled=await runMorningDryRun({configPath:fixture.configPath,now:NOW,brownWorkerRunner:runner,brownHandoffWriter:handoff,completionClock:()=>completedAt});
 assert.equal(calls,1);assert.equal(enabled.brownWorkers.reportedResults,14);
 assert.deepEqual(order,['handoff']);assert.equal(enabled.brownHandoff.deliveryStatus,'LOCAL_VAULT_ONLY_NOT_USER_RECEIPT');
 assert.equal(enabled.maya.externalActionsAllowed,false);
 assert.equal(enabled.postRunSelfCheck.budgetChangesPerformed,false);
});

// Keep Brown runtime checks in the existing AI-manager CI command.
import './brown-codex-worker.test.mjs';
import './brown-worker-cycle.test.mjs';
import './brown-route-lifecycle.test.mjs';
import './brown-maya-receipt-port.test.mjs';
import './maya-scheduled-review.test.mjs';
import './brown-business-work-plan.test.mjs';
import './brown-segment-research.test.mjs';
import './brown-morning-handoff.test.mjs';
import './brown-existing-pipeline.test.mjs';
