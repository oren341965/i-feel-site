import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { hostname } from 'node:os';
import test from 'node:test';
import { promisify } from 'node:util';

import {
  acknowledgeMayaSalesTask,
  beginMayaReadOnlyReview,
  assignMayaSalesTask,
  createMayaSalesTask,
  createMayaActionAuthorization,
  createMayaSalesTaskAck,
  createMayaSalesTaskResult,
  createManagerHandshake,
  createManagerSystemTestResponse,
  createMayaReadyResponse,
  emitManagerHandshake,
  emitMayaReady,
  evaluateMayaProductionReadiness,
  inspectMayaConnection,
  completeMayaProductionTask,
  prepareMayaProductionTask,
  processAssignedMayaTask,
  readAssignedMayaTasks,
  reconcileMayaSalesTask,
  reviewMayaTaskReadOnly,
  respondToMayaSystemTests,
  submitMayaSalesTaskResult,
  syncMayaSalesTaskState,
  validateMayaSalesTaskMessage,
  validateMayaSystemTestEvent,
} from '../.claude/skills/ai-sales-manager/scripts/maya-vault-bridge.mjs';
import { runMayaTaskProductionCommand } from '../.claude/skills/ai-sales-manager/scripts/maya-task-production-runner.mjs';

const REPO = resolve(import.meta.dirname, '..');
const NOW = new Date('2026-08-21T10:00:00.000Z');
const CURRENT_MAYA_CONTROL = Object.freeze({
  mayaState: 'PAUSED_BY_PHASE_2',
  documentedOnly: true,
  verifiedSkillCount: 0,
  serviceIdentityVerified: false,
  whatsappTelemetryVerified: false,
  emailSnapshotFresh: false,
  gmailProfileRole: 'OREN',
  proactiveMessagingApproval: 'PENDING',
});
let fixtureCounter = 0;
const execFileAsync = promisify(execFile);

test('email readiness removes only the unrelated global WhatsApp prerequisite', () => {
  const control = { mayaState: 'ACTIVE', documentedOnly: false, verifiedSkillCount: 4,
    serviceIdentityVerified: true, whatsappTelemetryVerified: false,
    emailSnapshotFresh: true, gmailProfileRole: 'MAYA', proactiveMessagingApproval: 'APPROVED' };
  assert.equal(evaluateMayaProductionReadiness(control, { channel: 'EMAIL' }).ready, true);
  for (const channel of [undefined, 'WHATSAPP', 'UNKNOWN']) {
    assert.deepEqual(evaluateMayaProductionReadiness(control, { channel }).blockers, ['MAYA_WHATSAPP_TELEMETRY_MISSING']);
  }
  assert.deepEqual(evaluateMayaProductionReadiness({ ...control, gmailProfileRole: 'OREN' }, { channel: 'EMAIL' }).blockers, ['WRONG_GMAIL_PROFILE']);
  assert.equal(evaluateMayaProductionReadiness(CURRENT_MAYA_CONTROL, { channel: 'EMAIL' }).ready, false);
});

test('email prepare keeps customer-specific evidence gates with WhatsApp disabled', async (t) => {
  const cases = [
    ['new inbound acknowledgement', 'INBOUND_ACKNOWLEDGEMENT', () => {}, 'READY_FOR_EXACT_APPROVED_ACTION'],
    ['verified files', 'FILES_RECEIVED_ACKNOWLEDGEMENT', () => {}, 'READY_FOR_EXACT_APPROVED_ACTION'],
    ['unverified files', 'FILES_RECEIVED_ACKNOWLEDGEMENT', (e) => { e.gmail.newInbound.attachmentsVerified = false; }, 'ATTACHMENTS_NOT_VERIFIED'],
    ['wrong inbound message', 'INBOUND_ACKNOWLEDGEMENT', (e) => { e.channel.replyToMessageIdSha256 = '3'.repeat(64); }, 'NEW_INBOUND_REPLY_NOT_VERIFIED'],
    ['already answered inbound', 'INBOUND_ACKNOWLEDGEMENT', (e) => { e.gmail.newInbound.alreadyAnswered = true; }, 'NEW_INBOUND_REPLY_NOT_VERIFIED'],
    ['old inbound message', 'INBOUND_ACKNOWLEDGEMENT', (e) => { e.gmail.newInbound.receivedAt = '2026-11-22T10:00:00.000Z'; }, 'INBOUND_MESSAGE_STALE'],
    ['missing cross-channel review', 'STATUS_FOLLOWUP', (e) => { delete e.channel.crossChannelResponseCheck; }, 'CROSS_CHANNEL_RESPONSE_CHECK_INCOMPLETE'],
    ['cross-channel identity mismatch', 'STATUS_FOLLOWUP', (e) => { e.channel.crossChannelResponseCheck.recipientIdentitySha256 = '4'.repeat(64); }, 'CROSS_CHANNEL_RESPONSE_CHECK_INCOMPLETE'],
    ['stale cross-channel review', 'STATUS_FOLLOWUP', (e) => { e.channel.crossChannelResponseCheck.checkedAt = '2026-11-23T10:00:00.000Z'; }, 'CROSS_CHANNEL_EVIDENCE_STALE'],
    ['completed required checks', 'STATUS_FOLLOWUP', () => {}, 'READY_FOR_EXACT_APPROVED_ACTION'],
    ['email scope blocks old WhatsApp tasks', 'STATUS_FOLLOWUP', () => {}, 'MAYA_TASK_CHANNEL_NOT_AUTHORIZED', 'WHATSAPP'],
    ['email scope rejects a broadened channel list', 'STATUS_FOLLOWUP', (e, c) => { c.taskQueue.emailRouteAuthorization.channels.push('WHATSAPP'); }, 'MAYA_TASK_CHANNEL_NOT_AUTHORIZED'],
  ];
  for (const [name, kind, modify, expected, actionChannel = 'EMAIL'] of cases) await t.test(name, async (st) => {
    const f = await fixture(st);
    const now = new Date('2026-11-24T10:00:00.000Z');
    const config = JSON.parse(await readFile(f.mayaConfigPath, 'utf8'));
    config.identity = { role: 'maya-agent', machineId: 'synthetic-maya', serviceIdentityVerified: true, serviceIdentityId: 'synthetic-email-test' };
    config.taskQueue = { productionExecutionAllowed: true, productionExecutionRequiresReadyGate: true, productionExecutionMode: 'TWO_PHASE_APPROVED_ACTION', mondayWritesAllowed: false, emailRouteAuthorization: { channels: ['EMAIL'] } };
    config.controlState = { mayaState: 'ACTIVE', documentedOnly: false, verifiedSkillCount: 4,
      serviceIdentityVerified: true, whatsappTelemetryVerified: actionChannel === 'WHATSAPP',
      emailSnapshotFresh: true, gmailProfileRole: 'MAYA', proactiveMessagingApproval: 'APPROVED' };
    await writeFile(f.mayaConfigPath, JSON.stringify(config));
    const authorization = createMayaActionAuthorization({ approval_id: 'synthetic-email-approval',
      approved_at: '2026-11-24T09:00:00.000Z', expires_at: '2026-11-25T09:00:00.000Z',
      channel: actionChannel, action_kind: kind, approved_content: 'Synthetic exact approved email.', next_treatment_date: '2026-11-25' });
    const { assignment } = await assignMayaSalesTask({ configPath: f.managerConfigPath, now, input: {
      task_id: `synthetic-email-${fixtureCounter}`, monday_board_id: '2732725332', monday_item_id: '1234567890',
      customer_name: 'Synthetic customer', current_sales_status: 'Open', instruction: 'Synthetic offline test.',
      required_action: kind, monday_item_source: 'MONDAY_LIVE', monday_item_verified_at: now.toISOString(),
      control_state: config.controlState, action_authorization: authorization, test_task: false,
    } });
    assert.equal(assignment.execution_gate.ready, true);
    const evidence = {
      monday: { verified: true, boardId: assignment.monday_board_id, itemId: assignment.monday_item_id,
        verifiedAt: now.toISOString(), eligible: true, futureTimeline: false, salesEnded: false, customerIdentitySha256: '1'.repeat(64) },
      gmail: { checked: true, checkedAt: now.toISOString(), responseFound: false, optOutFound: false,
        newInbound: { verified: true, replyNeeded: true, alreadyAnswered: false, attachmentsVerified: true,
          checkedAt: now.toISOString(), receivedAt: now.toISOString(), messageIdSha256: '2'.repeat(64) } },
      channel: { channel: actionChannel, identityVerified: true, directRecipientVerified: true, recentConversationRead: true,
        verifiedAt: now.toISOString(), recipientIdentitySha256: '1'.repeat(64), responseFound: false, optOutFound: false,
        equivalentMessageWithinDays: false, unansweredAttempts: 0, isIsraeliHoliday: false,
        replyToMessageIdSha256: '2'.repeat(64), crossChannelResponseCheck: {
          complete: true, checkedAt: now.toISOString(), recipientIdentitySha256: '1'.repeat(64), responseFound: false } },
      preview: { ready: true, idempotencyKey: assignment.task_id, channel: actionChannel, recipientType: 'CUSTOMER',
        directRecipientVerified: true, recipientIdentitySha256: '1'.repeat(64), approvedContentSha256: authorization.approved_content_sha256 },
    };
    modify(evidence, config);
    await writeFile(f.mayaConfigPath, JSON.stringify(config));
    if (expected === 'MAYA_TASK_CHANNEL_NOT_AUTHORIZED') {
      await assert.rejects(() => prepareMayaProductionTask({ configPath: f.mayaConfigPath, taskId: assignment.task_id, evidence, now }), /MAYA_TASK_CHANNEL_NOT_AUTHORIZED/);
      assert.equal((await readdir(join(f.vaultRoot, 'AI-Sales', '_bus', 'maya-to-manager'))).length, 0);
      return;
    }
    const result = await prepareMayaProductionTask({ configPath: f.mayaConfigPath, taskId: assignment.task_id, evidence, now });
    if (expected === 'READY_FOR_EXACT_APPROVED_ACTION') assert.equal(result.status, expected);
    else { assert.equal(result.status, 'BLOCKED'); assert.equal(result.result.next_action, expected); }
    assert.deepEqual(result.safety, { externalSends: 0, gmailMutations: 0, mondayWrites: 0 });
  });
});

async function fixture(t) {
  fixtureCounter += 1;
  const root = resolve(REPO, `.ai-manager-data/maya-vault-bridge-${process.pid}-${fixtureCounter}`);
  const vaultRoot = join(root, 'vault');
  const managerConfigPath = join(root, 'manager.json');
  const mayaConfigPath = join(root, 'maya.json');
  await mkdir(join(vaultRoot, '.obsidian'), { recursive: true });
  const common = {
    schemaVersion: 1,
    maturity: 0,
    timezone: 'Asia/Jerusalem',
    VAULT_ROOT: vaultRoot,
  };
  await writeFile(managerConfigPath, JSON.stringify({ ...common, runtimeRoot: join(root, 'manager') }), 'utf8');
  await writeFile(mayaConfigPath, JSON.stringify({
    ...common,
    runtimeRoot: join(root, 'maya'),
    identity: { role: 'maya-agent', machineId: 'maya-office' },
  }), 'utf8');
  t.after(async () => {
    const privateRoot = resolve(REPO, '.ai-manager-data');
    if (!root.startsWith(`${privateRoot}\\`) && !root.startsWith(`${privateRoot}/`)) {
      throw new Error('unsafe Maya bridge fixture cleanup path');
    }
    await rm(root, { recursive: true, force: true });
  });
  return { root, vaultRoot, managerConfigPath, mayaConfigPath };
}

async function readOnlyReviewFixture(t, { taskId = null } = {}) {
  const context = await fixture(t);
  const config = JSON.parse(await readFile(context.mayaConfigPath, 'utf8'));
  config.identity = {
    role: 'maya-agent', machineId: hostname(), serviceIdentityVerified: true,
    serviceIdentityId: 'maya-test-read-only-identity',
  };
  config.taskQueue = {
    protocol: 'MAYA_SALES_TASK_V2', ackResultWritesAllowed: true,
    mondayWritesAllowed: false, productionExecutionAllowed: false,
    commissioningReadOnlyWritesAllowed: false,
  };
  config.controlState = CURRENT_MAYA_CONTROL;
  await writeFile(context.mayaConfigPath, JSON.stringify(config), 'utf8');
  const assigned = await assignMayaSalesTask({
    configPath: context.managerConfigPath, now: NOW,
    input: {
      task_id: taskId ?? `maya-review-test-${fixtureCounter}`,
      monday_board_id: '2732725332', monday_item_id: '1234567890',
      customer_name: 'Synthetic test customer', current_sales_status: 'Proposal preparation',
      instruction: 'Read the assigned item and historical evidence; prepare a local recommendation.',
      required_action: 'REPORT_ONLY: no customer contact and no Monday changes.',
      monday_item_source: 'MONDAY_LIVE', monday_item_verified_at: NOW.toISOString(),
      test_task: false,
      execution_gate: { ready: false, status: 'MAYA_PRODUCTION_BLOCKED', blockers: ['CUSTOMER_OUTREACH_NOT_AUTHORIZED'] },
    },
  });
  // Prove backwards-compatible transport for the immutable pre-authorization contract.
  const assignment = { ...assigned.assignment };
  delete assignment.action_authorization;
  await writeFile(assigned.write.path, JSON.stringify(assignment), 'utf8');
  const evidence = {
    taskId: assignment.task_id,
    reviewAttemptId: 'review-attempt-1',
    identity: {
      verified: true, verifiedAt: NOW.toISOString(),
      serviceIdentityId: config.identity.serviceIdentityId, machineId: config.identity.machineId,
    },
    monday: {
      verified: true, sourceMode: 'LIVE_READ_ONLY', verifiedAt: NOW.toISOString(),
      boardId: assignment.monday_board_id, itemId: assignment.monday_item_id,
    },
    review: {
      scopeComplete: true, evidenceRef: 'review-live-source-evidence-001',
      result: 'The assigned source review is recorded; no customer action was performed.',
      nextAction: 'OWNER_REVIEW_LOCAL_RECOMMENDATION',
    },
    safety: { externalSends: 0, gmailMutations: 0, mondayWrites: 0 },
  };
  return { ...context, assignment, assignedPath: assigned.write.path, config, evidence };
}

test('real read-only review preserves a legacy assignment and never completes its business task', async (t) => {
  const f = await readOnlyReviewFixture(t);
  const original = await readFile(f.assignedPath, 'utf8');
  const reviewed = await reviewMayaTaskReadOnly({
    configPath: f.mayaConfigPath, taskId: f.assignment.task_id, evidence: f.evidence, now: NOW,
  });
  assert.equal(reviewed.status, 'READ_ONLY_REVIEWED');
  assert.equal(reviewed.acknowledgement.execution_origin, 'MAYA_WORKSTATION');
  assert.equal(reviewed.result.execution_mode, 'READ_ONLY_REVIEW');
  assert.equal(reviewed.result.read_only_evidence.disposition, 'REVIEWED');
  assert.equal(reviewed.result.next_treatment_date, null);
  assert.deepEqual(reviewed.safety, { externalSends: 0, gmailMutations: 0, mondayWrites: 0 });
  assert.equal(await readFile(f.assignedPath, 'utf8'), original);
  assert.deepEqual(JSON.parse(await readFile(f.mayaConfigPath, 'utf8')), f.config);
  const state = reconcileMayaSalesTask({
    assignment: f.assignment, responses: [reviewed.acknowledgement, reviewed.result],
    mondayReadback: {
      mode: 'LIVE', verified: true, monday_board_id: f.assignment.monday_board_id,
      monday_item_id: f.assignment.monday_item_id, verified_at: NOW.toISOString(),
      result_recorded: true, next_action_recorded: true,
    },
  });
  assert.equal(state.execution_state, 'ASSIGNED_TO_MAYA');
  assert.equal(state.ack_received, false);
  assert.equal(state.result_received, false);
  assert.equal(state.completed, false);
  assert.equal(state.protocol_completed, false);
  assert.equal(state.monday_update_verified, false);
  assert.equal(state.read_only_review.disposition, 'REVIEWED');
  assert.equal(state.read_only_review.business_task_completed, false);
  const busFiles = await readdir(join(f.vaultRoot, 'AI-Sales', '_bus', 'maya-to-manager'));
  assert.equal(busFiles.length, 2);
  await assert.rejects(stat(join(f.root, 'maya', 'state', 'maya-tasks')), { code: 'ENOENT' });
});

test('read-only review requires actual host and fresh matching identity before writing an ACK', async (t) => {
  const cases = [
    ['missing configured identity', (f) => { f.config.identity.serviceIdentityVerified = false; }, 'MAYA_SERVICE_IDENTITY_MISSING'],
    ['wrong actual host', (f) => { f.config.identity.machineId = 'another-maya-host'; f.evidence.identity.machineId = 'another-maya-host'; }, 'MAYA_WORKSTATION_HOST_MISMATCH'],
    ['missing live identity', (f) => { delete f.evidence.identity; }, 'MAYA_LIVE_IDENTITY_NOT_VERIFIED'],
    ['wrong service identity', (f) => { f.evidence.identity.serviceIdentityId = 'another-identity'; }, 'MAYA_LIVE_IDENTITY_NOT_VERIFIED'],
    ['stale live identity', (f) => { f.evidence.identity.verifiedAt = '2026-08-20T10:00:00.000Z'; }, 'MAYA_IDENTITY_EVIDENCE_STALE'],
    ['transport disabled', (f) => { f.config.taskQueue.ackResultWritesAllowed = false; }, 'MAYA_READ_ONLY_TRANSPORT_DISABLED'],
  ];
  for (const [name, modify, code] of cases) await t.test(name, async (st) => {
    const f = await readOnlyReviewFixture(st);
    modify(f);
    await writeFile(f.mayaConfigPath, JSON.stringify(f.config), 'utf8');
    await assert.rejects(() => reviewMayaTaskReadOnly({
      configPath: f.mayaConfigPath, taskId: f.assignment.task_id, evidence: f.evidence, now: NOW,
    }), new RegExp(code));
    assert.deepEqual(await readdir(join(f.vaultRoot, 'AI-Sales', '_bus', 'maya-to-manager')), []);
  });
});

test('read-only review rejects absent or nonzero caller safety before any ACK or result', async (t) => {
  for (const field of ['missing', 'externalSends', 'gmailMutations', 'mondayWrites']) await t.test(field, async (st) => {
    const f = await readOnlyReviewFixture(st);
    if (field === 'missing') delete f.evidence.safety;
    else f.evidence.safety[field] = 1;
    await assert.rejects(() => reviewMayaTaskReadOnly({
      configPath: f.mayaConfigPath, taskId: f.assignment.task_id, evidence: f.evidence, now: NOW,
    }), /MAYA_READ_ONLY_ZERO_ACTION_EVIDENCE_REQUIRED/);
    assert.deepEqual(await readdir(join(f.vaultRoot, 'AI-Sales', '_bus', 'maya-to-manager')), []);
  });
});

test('read-only source failures return authenticated structured blockers without claiming source success', async (t) => {
  const cases = [
    ['missing Monday', (e) => { delete e.monday; }, 'MONDAY_ITEM_MISMATCH'],
    ['wrong item', (e) => { e.monday.itemId = '987654321'; }, 'MONDAY_ITEM_MISMATCH'],
    ['wrong board', (e) => { e.monday.boardId = '987654321'; }, 'MONDAY_ITEM_MISMATCH'],
    ['wrong task', (e) => { e.taskId = 'another-task'; }, 'MAYA_READ_ONLY_TASK_MISMATCH'],
    ['stale evidence', (e) => { e.monday.verifiedAt = '2026-08-20T10:00:00.000Z'; }, 'MONDAY_EVIDENCE_STALE'],
    ['future evidence', (e) => { e.monday.verifiedAt = '2026-08-22T10:00:00.000Z'; }, 'MONDAY_EVIDENCE_STALE'],
    ['snapshot source', (e) => { e.monday.sourceMode = 'LOCAL_SNAPSHOT'; }, 'MONDAY_ITEM_MISMATCH'],
    ['partial scope', (e) => { e.review.scopeComplete = false; }, 'MAYA_READ_ONLY_SCOPE_INCOMPLETE'],
    ['private contact', (e) => { e.review.result = 'Contact private@example.test'; }, 'MAYA_READ_ONLY_RESULT_CONTAINS_CONTACT_DATA'],
  ];
  for (const [name, modify, code] of cases) await t.test(name, async (st) => {
    const f = await readOnlyReviewFixture(st);
    modify(f.evidence);
    const blocked = await reviewMayaTaskReadOnly({
      configPath: f.mayaConfigPath, taskId: f.assignment.task_id, evidence: f.evidence, now: NOW,
    });
    assert.equal(blocked.status, 'READ_ONLY_BLOCKED');
    assert.equal(blocked.result.next_action, code);
    assert.equal(blocked.acknowledgement.service_identity_verified, true);
    assert.equal(blocked.result.read_only_evidence.monday_verified_at, null);
    assert.equal(blocked.result.read_only_evidence.evidence_ref, null);
    assert.equal(blocked.result.external_actions_performed, false);
    assert.equal(blocked.result.monday_writes_performed, false);
    assert.equal(JSON.stringify(blocked).includes('private@example.test'), false);
  });
});

test('read-only retries reuse one attempt but recover transient blockers with a new immutable attempt', async (t) => {
  const f = await readOnlyReviewFixture(t);
  const blockedEvidence = structuredClone(f.evidence);
  delete blockedEvidence.monday;
  const args = { configPath: f.mayaConfigPath, taskId: f.assignment.task_id, now: NOW };
  const blocked = await reviewMayaTaskReadOnly({ ...args, evidence: blockedEvidence });
  const duplicate = await reviewMayaTaskReadOnly({ ...args, evidence: f.evidence });
  assert.equal(duplicate.status, 'DUPLICATE_READ_ONLY_RESULT_REUSED');
  assert.deepEqual(duplicate.result, blocked.result);
  f.evidence.reviewAttemptId = 'review-attempt-2';
  const recovered = await reviewMayaTaskReadOnly({ ...args, evidence: f.evidence, now: new Date(NOW.getTime() + 60_000) });
  assert.equal(recovered.status, 'READ_ONLY_REVIEWED');
  assert.notEqual(recovered.result.message_id, blocked.result.message_id);
  const state = reconcileMayaSalesTask({
    assignment: f.assignment,
    responses: [blocked.acknowledgement, blocked.result, recovered.acknowledgement, recovered.result],
  });
  assert.equal(state.read_only_review.disposition, 'REVIEWED');
  assert.equal(state.read_only_review.review_attempt_id, 'review-attempt-2');
  assert.equal(state.completed, false);
  const missingAck = reconcileMayaSalesTask({
    assignment: f.assignment, responses: [blocked.acknowledgement, recovered.result],
  });
  assert.equal(missingAck.read_only_review.result_received, false);
  assert.ok(missingAck.errors.includes('MAYA_READ_ONLY_ACK_MISSING_OR_MISMATCHED'));
  const newestPendingAck = {
    ...recovered.acknowledgement,
    message_id: 'review-attempt-3-ack', review_attempt_id: 'review-attempt-3',
    event_at: new Date(NOW.getTime() + 120_000).toISOString(),
  };
  const pendingState = reconcileMayaSalesTask({
    assignment: f.assignment,
    responses: [blocked.acknowledgement, blocked.result, recovered.acknowledgement, recovered.result, newestPendingAck],
  });
  assert.equal(pendingState.read_only_review.review_attempt_id, 'review-attempt-3');
  assert.equal(pendingState.read_only_review.disposition, 'ACKNOWLEDGED');
  assert.equal(pendingState.read_only_review.result_received, false);
  assert.deepEqual(pendingState.errors, []);
  assert.equal((await readdir(join(f.vaultRoot, 'AI-Sales', '_bus', 'maya-to-manager'))).length, 4);
});

test('read-only duplicate result needs the matching authenticated ACK and current identity', async (t) => {
  for (const change of ['missing ACK', 'different identity']) await t.test(change, async (st) => {
    const f = await readOnlyReviewFixture(st);
    const args = { configPath: f.mayaConfigPath, taskId: f.assignment.task_id, evidence: f.evidence, now: NOW };
    const reviewed = await reviewMayaTaskReadOnly(args);
    if (change === 'missing ACK') {
      // This file is owned by this test's isolated fixture, never a live Bus.
      await rm(reviewed.ackWrite.path);
    } else {
      f.config.identity.serviceIdentityId = 'replacement-maya-test-identity';
      f.evidence.identity.serviceIdentityId = f.config.identity.serviceIdentityId;
      await writeFile(f.mayaConfigPath, JSON.stringify(f.config), 'utf8');
    }
    await assert.rejects(() => reviewMayaTaskReadOnly(args), /MAYA_READ_ONLY_RESULT_RECONCILIATION_REQUIRED/);
  });
});

test('read-only results cannot claim a send, Monday write, or customer-action completion', async (t) => {
  const f = await readOnlyReviewFixture(t);
  const reviewed = await reviewMayaTaskReadOnly({
    configPath: f.mayaConfigPath, taskId: f.assignment.task_id, evidence: f.evidence, now: NOW,
  });
  for (const edit of [
    { external_actions_performed: true }, { monday_writes_performed: true },
    { execution_state: 'RESPONSE_RECEIVED_AND_MONDAY_UPDATED' },
    { execution_state: 'WAITING_FOR_CUSTOMER' }, { next_treatment_date: '2026-08-24' },
    { execution_origin: 'ISOLATED_TEST' },
  ]) assert.equal(validateMayaSalesTaskMessage({ ...reviewed.result, ...edit }).accepted, false);
  const missingMode = { ...reviewed.result };
  delete missingMode.execution_mode;
  assert.equal(validateMayaSalesTaskMessage(missingMode).accepted, false);
  await assert.rejects(() => prepareMayaProductionTask({
    configPath: f.mayaConfigPath, taskId: f.assignment.task_id, evidence: {}, now: NOW,
  }), /MAYA_PRODUCTION_GATE_BLOCKED/);
  await assert.rejects(() => submitMayaSalesTaskResult({
    configPath: f.mayaConfigPath, taskId: f.assignment.task_id, now: NOW,
    resultInput: { execution_state: 'MAYA_EXECUTED', result: 'Do not bypass the production gate.' },
  }), /production execution is blocked/);
});

test('existing runner exposes read-only mode without interpreting it as production completion', async (t) => {
  const f = await readOnlyReviewFixture(t, { taskId: 'a'.repeat(128) });
  const result = await runMayaTaskProductionCommand({
    command: 'review-read-only', configPath: f.mayaConfigPath, taskId: f.assignment.task_id,
    input: f.evidence, now: NOW,
  });
  assert.equal(result.status, 'READ_ONLY_REVIEWED');
  assert.equal(result.action, null);
  assert.equal(result.result.execution_mode, 'READ_ONLY_REVIEW');
  assert.equal(result.result.business_task_completed, false);
  assert.deepEqual(result.safety, { externalSends: 0, gmailMutations: 0, mondayWrites: 0 });
});

test('manager and Maya handshake completes through the shared Vault without external actions', async (t) => {
  const { managerConfigPath, mayaConfigPath } = await fixture(t);
  const managerFirst = await emitManagerHandshake({ configPath: managerConfigPath, now: NOW });
  assert.equal(managerFirst.write.created, true);
  assert.equal(managerFirst.connection.status, 'WAITING_FOR_MAYA');
  const managerAgain = await emitManagerHandshake({ configPath: managerConfigPath, now: NOW });
  assert.equal(managerAgain.write.created, false);
  assert.equal(managerAgain.write.idempotentReuse, true);

  const maya = await emitMayaReady({ configPath: mayaConfigPath, now: NOW });
  assert.equal(maya.write.created, true);
  assert.equal(maya.connection.status, 'CONNECTED_DRY_RUN');
  assert.equal(maya.connection.safety.externalSends, 0);
  assert.equal(maya.connection.safety.mondayWrites, 0);

  const managerCheck = await inspectMayaConnection({ configPath: managerConfigPath, now: NOW });
  assert.equal(managerCheck.status, 'CONNECTED_DRY_RUN');
  assert.equal(managerCheck.managerRequest.id, managerFirst.message.id);
  assert.equal(managerCheck.mayaResponse.id, maya.message.id);
});

test('Maya bridge messages are bounded maturity-0 tasks and correlated results', () => {
  const request = createManagerHandshake(NOW, 'Asia/Jerusalem');
  assert.equal(request.source, 'ai-sales-manager');
  assert.equal(request.target, 'maya-agent');
  assert.equal(request.type, 'task');
  assert.equal(request.payload.facts.includes('external_sends=FORBIDDEN'), true);
  const response = createMayaReadyResponse({ request, machine: 'maya-office', now: NOW });
  assert.equal(response.correlationId, request.id);
  assert.equal(response.type, 'result');
  assert.equal(response.payload.decision, 'MAYA_WORKSTATION_READY_DRY_RUN');
  assert.equal(JSON.stringify(response).includes('@'), false);
});

test('manager idempotently answers the deployed Maya SYSTEM_TEST protocol', async (t) => {
  const { vaultRoot, managerConfigPath } = await fixture(t);
  await emitManagerHandshake({ configPath: managerConfigPath, now: NOW });
  const event = {
    schema_version: 1,
    event_id: 'a123f57b-a16f-4256-80e7-af2c8761e823',
    generated_at: NOW.toISOString(),
    source: 'maya-agent',
    event_type: 'SYSTEM_TEST',
    monday_item_id: null,
    customer_name: null,
    channel: 'vault',
    summary: 'Maya computer can write to shared Vault',
    classification: 'loop-test',
    requires_manager_judgment: false,
    requires_oren_approval: false,
    attachments: [],
    source_reference: 'manager-to-maya-bootstrap-2026-08-21',
    dry_run: true,
    maturity: 0,
    mode: 'REPORT_ONLY',
  };
  assert.equal(validateMayaSystemTestEvent(event, { now: NOW }).accepted, true);
  const response = createManagerSystemTestResponse({ event, now: NOW });
  assert.equal(response.type, 'SYSTEM_TEST_RESPONSE');
  assert.equal(response.source_event_id, event.event_id);
  assert.equal(response.external_actions_performed, false);

  const eventPath = join(vaultRoot, 'AI-Sales', '_bus', 'maya-to-manager', 'system-test.json');
  await writeFile(eventPath, JSON.stringify(event), 'utf8');
  const waiting = await inspectMayaConnection({ configPath: managerConfigPath, now: NOW });
  assert.equal(waiting.status, 'WAITING_FOR_MANAGER_RESPONSE');

  const first = await respondToMayaSystemTests({ configPath: managerConfigPath, now: NOW });
  assert.equal(first.testsAccepted, 1);
  assert.equal(first.responsesCreated, 1);
  assert.equal(first.connection.status, 'CONNECTED_DRY_RUN');
  assert.equal(first.connection.standaloneMayaAgentSkillCreated, false);
  assert.equal(first.safety.externalSends, 0);

  const second = await respondToMayaSystemTests({ configPath: managerConfigPath, now: NOW });
  assert.equal(second.responsesCreated, 0);
  assert.equal(second.responsesReused, 1);
  assert.equal(second.connection.managerSystemTestResponse.sourceEventId, event.event_id);
});

test('Maya bridge rejects invalid identity and installer contains no scheduler or connector activation', async (t) => {
  const { managerConfigPath, mayaConfigPath } = await fixture(t);
  await emitManagerHandshake({ configPath: managerConfigPath, now: NOW });
  const config = JSON.parse(await readFile(mayaConfigPath, 'utf8'));
  config.identity.machineId = 'Maya PC!';
  await writeFile(mayaConfigPath, JSON.stringify(config), 'utf8');
  await assert.rejects(() => emitMayaReady({ configPath: mayaConfigPath, now: NOW }), /machineId/i);

  const installer = await readFile(resolve(REPO, 'scripts/workstations/install-maya-runtime.ps1'), 'utf8');
  assert.equal(/Register-ScheduledTask|schtasks/i.test(installer), false);
  assert.equal(/password|client_secret|access_token/i.test(installer), false);
  assert.equal(installer.includes('taskSchedulerInstalled = $false'), true);
  assert.equal(installer.includes('externalActionsPerformed = $false'), true);
});

test('read-only Maya connection inspection does not create missing bus folders', async (t) => {
  const { root, vaultRoot } = await fixture(t);
  const emptyVault = join(root, 'empty-vault');
  await mkdir(join(emptyVault, '.obsidian'), { recursive: true });
  const configPath = join(root, 'empty-config.json');
  await writeFile(configPath, JSON.stringify({
    maturity: 0,
    timezone: 'Asia/Jerusalem',
    runtimeRoot: join(root, 'runtime'),
    VAULT_ROOT: emptyVault,
  }), 'utf8');
  await assert.rejects(() => inspectMayaConnection({ configPath, now: NOW }), /directory is missing/i);
  await assert.rejects(
    () => stat(join(emptyVault, 'AI-Sales', '_bus', 'manager-to-maya')),
    (error) => error?.code === 'ENOENT',
  );
  assert.equal(vaultRoot.endsWith('vault'), true);
});

test('isolated Maya sales task completes Assignment -> ACK -> Result -> Monday gate -> state without external writes', async (t) => {
  const { managerConfigPath, mayaConfigPath } = await fixture(t);
  const assigned = await assignMayaSalesTask({
    configPath: managerConfigPath,
    now: NOW,
    input: {
      task_id: 'maya-sales-internal-test-001',
      monday_board_id: '2732725332',
      monday_item_id: '1234567890',
      customer_name: 'INTERNAL TEST CUSTOMER',
      current_sales_status: '9. וידוא קבלת ההצעה',
      instruction: 'Verify the Maya task protocol without contacting a customer.',
      required_action: 'INTERNAL_TEST_NO_EMAIL_NO_WHATSAPP',
      due_date: '2026-08-22',
      priority: 'NORMAL',
      next_action: null,
      next_treatment_date: null,
      monday_item_source: 'ISOLATED_TEST',
      monday_item_verified_at: NOW.toISOString(),
      test_task: true,
      control_state: CURRENT_MAYA_CONTROL,
    },
  });
  assert.equal(assigned.write.created, true);
  assert.equal(assigned.state.execution_state, 'ASSIGNED_TO_MAYA');
  assert.equal(assigned.state.completed, false);
  assert.equal(assigned.assignment.execution_gate.ready, false);

  const firstAck = await acknowledgeMayaSalesTask({
    configPath: mayaConfigPath,
    taskId: assigned.assignment.task_id,
    now: new Date('2026-08-21T10:01:00.000Z'),
    executionOrigin: 'ISOLATED_TEST',
  });
  assert.equal(firstAck.write.created, true);
  const repeatedAck = await acknowledgeMayaSalesTask({
    configPath: mayaConfigPath,
    taskId: assigned.assignment.task_id,
    now: new Date('2026-08-21T10:01:30.000Z'),
    executionOrigin: 'ISOLATED_TEST',
  });
  assert.equal(repeatedAck.write.created, false);
  assert.equal(repeatedAck.write.idempotentReuse, true);
  const acknowledged = await syncMayaSalesTaskState({
    configPath: managerConfigPath,
    taskId: assigned.assignment.task_id,
  });
  assert.equal(acknowledged.state.execution_state, 'MAYA_ACKNOWLEDGED');
  assert.equal(acknowledged.state.manager_status, 'מאיה קיבלה את המשימה');
  assert.equal(acknowledged.state.completed, false);

  const queue = await readAssignedMayaTasks({ configPath: mayaConfigPath });
  assert.equal(queue.tasks.length, 1);
  assert.equal(queue.tasks[0].task.task_id, assigned.assignment.task_id);
  let mondayReads = 0;
  let gmailReads = 0;
  const processed = await processAssignedMayaTask({
    configPath: mayaConfigPath,
    task: queue.tasks[0].task,
    now: new Date('2026-08-21T10:01:45.000Z'),
    adapters: {
      mondayRead: async ({ boardId, itemId }) => {
        mondayReads += 1;
        assert.equal(boardId, '2732725332');
        return { boardId, itemId, nextTreatmentDate: null };
      },
      gmailRead: async () => {
        gmailReads += 1;
        return { responseFound: true };
      },
    },
  });
  assert.equal(processed.ackWrite.created, false);
  assert.equal(processed.result.execution_state, 'MAYA_EXECUTED');
  assert.deepEqual(processed.safety, { externalSends: 0, gmailMutations: 0, mondayWrites: 0 });
  const duplicate = await processAssignedMayaTask({
    configPath: mayaConfigPath,
    task: queue.tasks[0].task,
    now: new Date('2026-08-21T10:01:50.000Z'),
    adapters: {
      mondayRead: async () => { throw new Error('DUPLICATE_MUST_NOT_READ_MONDAY'); },
      gmailRead: async () => { throw new Error('DUPLICATE_MUST_NOT_READ_GMAIL'); },
    },
  });
  assert.equal(duplicate.status, 'DUPLICATE_RESULT_REUSED');
  assert.equal(duplicate.duplicate, true);
  assert.equal(mondayReads, 1);
  assert.equal(gmailReads, 1);

  const firstResult = await submitMayaSalesTaskResult({
    configPath: mayaConfigPath,
    taskId: assigned.assignment.task_id,
    now: new Date('2026-08-21T10:02:00.000Z'),
    executionOrigin: 'ISOLATED_TEST',
    resultInput: {
      execution_state: 'RESPONSE_RECEIVED_AND_MONDAY_UPDATED',
      result: 'Isolated protocol result received; no customer contact occurred.',
      next_action: 'No production action; retain commissioning gate.',
      next_treatment_date: '2026-08-25',
      external_actions_performed: false,
      monday_writes_performed: false,
    },
  });
  assert.equal(firstResult.write.created, true);
  const repeatedResult = await submitMayaSalesTaskResult({
    configPath: mayaConfigPath,
    taskId: assigned.assignment.task_id,
    now: new Date('2026-08-21T10:02:30.000Z'),
    executionOrigin: 'ISOLATED_TEST',
    resultInput: {
      execution_state: 'RESPONSE_RECEIVED_AND_MONDAY_UPDATED',
      result: 'Isolated protocol result received; no customer contact occurred.',
      next_action: 'No production action; retain commissioning gate.',
      next_treatment_date: '2026-08-25',
      external_actions_performed: false,
      monday_writes_performed: false,
    },
  });
  assert.equal(repeatedResult.write.created, false);
  assert.equal(repeatedResult.write.idempotentReuse, true);

  const beforeReadback = await syncMayaSalesTaskState({
    configPath: managerConfigPath,
    taskId: assigned.assignment.task_id,
  });
  assert.equal(beforeReadback.state.execution_state, 'MAYA_EXECUTED');
  assert.equal(beforeReadback.state.completed, false);
  assert.deepEqual(beforeReadback.state.errors, ['MONDAY_READBACK_REQUIRED']);

  const afterReadback = await syncMayaSalesTaskState({
    configPath: managerConfigPath,
    taskId: assigned.assignment.task_id,
    mondayReadback: {
      mode: 'ISOLATED_TEST',
      verified: true,
      verified_at: '2026-08-21T10:03:00.000Z',
      monday_board_id: '2732725332',
      monday_item_id: '1234567890',
      result_recorded: true,
      next_action_recorded: true,
      next_treatment_date: '2026-08-25',
    },
  });
  assert.equal(afterReadback.state.execution_state, 'RESPONSE_RECEIVED_AND_MONDAY_UPDATED');
  assert.equal(afterReadback.state.protocol_completed, true);
  assert.equal(afterReadback.state.completed, false);
  assert.equal(afterReadback.state.isolated_test, true);
  assert.equal(afterReadback.state.manager_status, 'TEST_ONLY_COMPLETED');
  assert.equal(afterReadback.state.monday_update_verified, true);
  assert.equal(afterReadback.statePath, assigned.statePath);
  const persisted = JSON.parse(await readFile(afterReadback.statePath, 'utf8'));
  assert.equal(persisted.execution_state, 'RESPONSE_RECEIVED_AND_MONDAY_UPDATED');
  assert.equal(persisted.completed, false);
  assert.equal(assigned.assignment.external_actions_performed, false);
  assert.equal(assigned.assignment.monday_writes_performed, false);
});

test('legacy single-call processor refuses production and requires the two-phase runner', async (t) => {
  const { managerConfigPath, mayaConfigPath } = await fixture(t);
  const productionNow = new Date('2026-08-20T10:00:00.000Z');
  const mayaConfig = JSON.parse(await readFile(mayaConfigPath, 'utf8'));
  mayaConfig.identity = {
    role: 'maya-agent',
    machineId: 'desktop-maya',
    serviceIdentityVerified: true,
    serviceIdentityId: 'maya-front-office-codex-v10',
  };
  mayaConfig.taskQueue = {
    productionExecutionAllowed: true,
    productionExecutionRequiresReadyGate: true,
    productionExecutionMode: 'TWO_PHASE_APPROVED_ACTION',
    mondayWritesAllowed: false,
  };
  mayaConfig.controlState = {
    mayaState: 'ACTIVE', documentedOnly: false, verifiedSkillCount: 4,
    serviceIdentityVerified: true, whatsappTelemetryVerified: true,
    emailSnapshotFresh: true, gmailProfileRole: 'MAYA', proactiveMessagingApproval: 'APPROVED',
  };
  await writeFile(mayaConfigPath, JSON.stringify(mayaConfig), 'utf8');

  const authorization = createMayaActionAuthorization({
    approval_id: 'oren-customer-followup-20260820-001',
    approved_at: '2026-08-20T09:00:00.000Z',
    expires_at: '2026-08-21T14:59:59.000Z',
    channel: 'WHATSAPP',
    action_kind: 'STATUS_FOLLOWUP',
    approved_content: 'Exact approved customer follow-up.',
    next_treatment_date: '2026-08-23',
    no_further_outreach_before: '2026-08-26',
  });
  const assigned = await assignMayaSalesTask({
    configPath: managerConfigPath,
    now: productionNow,
    input: {
      task_id: 'maya-sales-production-action-001',
      monday_board_id: '2732725332',
      monday_item_id: '1234567890',
      customer_name: 'PRODUCTION TEST CUSTOMER',
      current_sales_status: '9. וידוא קבלת ההצעה',
      instruction: 'Perform only the separately approved status follow-up.',
      required_action: 'STATUS_FOLLOWUP',
      priority: 'NORMAL',
      monday_item_source: 'MONDAY_LIVE',
      monday_item_verified_at: productionNow.toISOString(),
      test_task: false,
      execution_gate: { ready: true, status: 'MAYA_PRODUCTION_READY', blockers: [] },
      action_authorization: authorization,
    },
  });

  let adapterCalls = 0;
  const processed = await processAssignedMayaTask({
    configPath: mayaConfigPath,
    task: assigned.assignment,
    now: productionNow,
    executionOrigin: 'MAYA_WORKSTATION',
    adapters: {
      mondayRead: async () => { adapterCalls += 1; },
    },
  });
  assert.equal(processed.accepted, false);
  assert.equal(processed.status, 'MAYA_TWO_PHASE_RUNNER_REQUIRED');
  assert.equal(adapterCalls, 0);
});

test('production Maya task without an action authorization fails closed before sending', async (t) => {
  const { managerConfigPath, mayaConfigPath } = await fixture(t);
  const productionNow = new Date('2026-08-20T10:00:00.000Z');
  const mayaConfig = JSON.parse(await readFile(mayaConfigPath, 'utf8'));
  mayaConfig.identity = {
    role: 'maya-agent', machineId: 'desktop-maya', serviceIdentityVerified: true,
    serviceIdentityId: 'maya-front-office-codex-v10',
  };
  mayaConfig.taskQueue = {
    productionExecutionAllowed: true,
    productionExecutionRequiresReadyGate: true,
    productionExecutionMode: 'TWO_PHASE_APPROVED_ACTION',
    mondayWritesAllowed: false,
  };
  mayaConfig.controlState = {
    mayaState: 'ACTIVE', documentedOnly: false, verifiedSkillCount: 4,
    serviceIdentityVerified: true, whatsappTelemetryVerified: true,
    emailSnapshotFresh: true, gmailProfileRole: 'MAYA', proactiveMessagingApproval: 'APPROVED',
  };
  await writeFile(mayaConfigPath, JSON.stringify(mayaConfig), 'utf8');
  const assigned = await assignMayaSalesTask({
    configPath: managerConfigPath,
    now: productionNow,
    input: {
      task_id: 'maya-sales-production-no-approval-001',
      monday_board_id: '2732725332',
      monday_item_id: '1234567890',
      customer_name: 'NO APPROVAL CUSTOMER',
      current_sales_status: '9. וידוא קבלת ההצעה',
      instruction: 'No action is authorized.',
      required_action: 'STATUS_FOLLOWUP',
      priority: 'NORMAL',
      monday_item_source: 'MONDAY_LIVE',
      monday_item_verified_at: productionNow.toISOString(),
      test_task: false,
      execution_gate: { ready: true, status: 'MAYA_PRODUCTION_READY', blockers: [] },
    },
  });
  const blocked = await prepareMayaProductionTask({
    configPath: mayaConfigPath,
    taskId: assigned.assignment.task_id,
    evidence: {},
    now: productionNow,
  });
  assert.equal(blocked.status, 'BLOCKED');
  assert.equal(blocked.result.next_action, 'MAYA_ACTION_AUTHORIZATION_MISSING');
  assert.deepEqual(blocked.safety, { externalSends: 0, gmailMutations: 0, mondayWrites: 0 });
});

test('two-phase production runner prepares without sending and completes only from a matching receipt', async (t) => {
  const { root, managerConfigPath, mayaConfigPath } = await fixture(t);
  const productionNow = new Date('2026-08-20T10:00:00.000Z');
  const mayaConfig = JSON.parse(await readFile(mayaConfigPath, 'utf8'));
  mayaConfig.identity = {
    role: 'maya-agent', machineId: 'desktop-maya', serviceIdentityVerified: true,
    serviceIdentityId: 'maya-front-office-codex-v10',
  };
  mayaConfig.taskQueue = {
    productionExecutionAllowed: true,
    productionExecutionRequiresReadyGate: true,
    productionExecutionMode: 'TWO_PHASE_APPROVED_ACTION',
    mondayWritesAllowed: false,
  };
  mayaConfig.controlState = {
    mayaState: 'ACTIVE', documentedOnly: false, verifiedSkillCount: 4,
    serviceIdentityVerified: true, whatsappTelemetryVerified: true,
    emailSnapshotFresh: true, gmailProfileRole: 'MAYA', proactiveMessagingApproval: 'APPROVED',
  };
  await writeFile(mayaConfigPath, JSON.stringify(mayaConfig), 'utf8');
  const authorization = createMayaActionAuthorization({
    approval_id: 'oren-two-phase-20260820-001',
    approved_at: '2026-08-20T09:00:00.000Z',
    expires_at: '2026-08-21T14:59:59.000Z',
    channel: 'WHATSAPP',
    action_kind: 'STATUS_FOLLOWUP',
    approved_content: 'Approved private content that must never enter runner output or local state.',
    next_treatment_date: '2026-08-23',
    no_further_outreach_before: '2026-08-26',
  });
  const assigned = await assignMayaSalesTask({
    configPath: managerConfigPath,
    now: productionNow,
    input: {
      task_id: 'maya-sales-two-phase-001',
      monday_board_id: '2732725332',
      monday_item_id: '1234567890',
      customer_name: 'PRIVATE CUSTOMER NAME',
      current_sales_status: '9. וידוא קבלת ההצעה',
      instruction: 'Use only the exact separately approved content.',
      required_action: 'STATUS_FOLLOWUP',
      priority: 'NORMAL',
      monday_item_source: 'MONDAY_LIVE',
      monday_item_verified_at: productionNow.toISOString(),
      test_task: false,
      execution_gate: { ready: true, status: 'MAYA_PRODUCTION_READY', blockers: [] },
      action_authorization: authorization,
    },
  });
  const customerIdentitySha256 = '1'.repeat(64);
  const evidence = {
    monday: {
      boardId: '2732725332', itemId: '1234567890', verified: true,
      verifiedAt: productionNow.toISOString(), eligible: true, futureTimeline: false, salesEnded: false,
      customerIdentitySha256,
    },
    gmail: {
      checked: true, checkedAt: productionNow.toISOString(), responseFound: false,
      optOutFound: false, needsOrenDecision: false,
    },
    channel: {
      channel: 'WHATSAPP', identityVerified: true, directRecipientVerified: true,
      recentConversationRead: true, responseFound: false, optOutFound: false,
      equivalentMessageWithinDays: false, unansweredAttempts: 0, isIsraeliHoliday: false,
      verifiedAt: productionNow.toISOString(), recipientIdentitySha256: customerIdentitySha256,
    },
    preview: {
      ready: true, idempotencyKey: assigned.assignment.task_id, channel: 'WHATSAPP',
      recipientType: 'CUSTOMER', directRecipientVerified: true,
      recipientIdentitySha256: customerIdentitySha256,
      approvedContentSha256: authorization.approved_content_sha256,
    },
  };
  const prepared = await prepareMayaProductionTask({
    configPath: mayaConfigPath, taskId: assigned.assignment.task_id, evidence, now: productionNow,
  });
  assert.equal(prepared.status, 'READY_FOR_EXACT_APPROVED_ACTION');
  assert.deepEqual(prepared.safety, { externalSends: 0, gmailMutations: 0, mondayWrites: 0 });
  const preparedText = await readFile(join(
    root, 'maya', 'state', 'maya-tasks', 'maya-sales-two-phase-001.prepared.json',
  ), 'utf8');
  assert.equal(preparedText.includes('PRIVATE CUSTOMER NAME'), false);
  assert.equal(preparedText.includes('Approved private content'), false);
  await assert.rejects(
    () => prepareMayaProductionTask({
      configPath: mayaConfigPath,
      taskId: assigned.assignment.task_id,
      evidence,
      now: new Date('2026-08-20T10:00:30.000Z'),
    }),
    /MAYA_PREPARED_ACTION_PENDING/,
  );
  await assert.rejects(
    () => prepareMayaProductionTask({
      configPath: mayaConfigPath,
      taskId: assigned.assignment.task_id,
      evidence,
      now: new Date('2026-08-20T10:06:00.000Z'),
    }),
    /MAYA_PREPARED_ACTION_EXPIRED_RECONCILIATION_REQUIRED/,
  );

  await assert.rejects(
    () => completeMayaProductionTask({
      configPath: mayaConfigPath,
      taskId: assigned.assignment.task_id,
      now: new Date('2026-08-20T10:01:00.000Z'),
      receipt: {
        sent: true, verifiedInConversation: true, idempotencyKey: assigned.assignment.task_id,
        channel: 'WHATSAPP', recipientType: 'CUSTOMER', approvedContentSha256: '0'.repeat(64),
        recipientIdentitySha256: customerIdentitySha256,
        externalActionId: 'whatsapp-message-two-phase-001', sentAt: '2026-08-20T10:01:00.000Z',
      },
    }),
    /APPROVED_ACTION_RECEIPT_INVALID/,
  );
  const completed = await completeMayaProductionTask({
    configPath: mayaConfigPath,
    taskId: assigned.assignment.task_id,
    now: new Date('2026-08-20T10:01:00.000Z'),
    receipt: {
      sent: true, verifiedInConversation: true, idempotencyKey: assigned.assignment.task_id,
      channel: 'WHATSAPP', recipientType: 'CUSTOMER',
      recipientIdentitySha256: customerIdentitySha256,
      approvedContentSha256: authorization.approved_content_sha256,
      externalActionId: 'whatsapp-message-two-phase-001', sentAt: '2026-08-20T10:01:00.000Z',
    },
  });
  assert.equal(completed.status, 'WAITING_FOR_CUSTOMER');
  assert.deepEqual(completed.safety, { externalSends: 1, gmailMutations: 0, mondayWrites: 0 });
  const duplicate = await completeMayaProductionTask({
    configPath: mayaConfigPath,
    taskId: assigned.assignment.task_id,
    now: new Date('2026-08-20T10:02:00.000Z'),
    receipt: {},
  });
  assert.equal(duplicate.status, 'DUPLICATE_RESULT_REUSED');
  assert.equal(duplicate.safety.externalSends, 0);
});

test('installed Maya task smoke proves the isolated end-to-end bridge and remains fail-closed', async (t) => {
  const { mayaConfigPath } = await fixture(t);
  const installedConfig = JSON.parse(await readFile(mayaConfigPath, 'utf8'));
  installedConfig.identity.machineRole = 'maya-front-office';
  installedConfig.identity.primaryEngine = 'codex';
  await writeFile(mayaConfigPath, JSON.stringify(installedConfig), 'utf8');
  const smokePath = resolve(REPO, '.claude/skills/ai-sales-manager/scripts/maya-task-e2e-smoke.mjs');
  const { stdout, stderr } = await execFileAsync(process.execPath, [smokePath, '--config', mayaConfigPath]);
  assert.equal(stderr, '');
  assert.match(stdout, /^MAYA_AGENT_FOUND=YES_ROLE_IDENTITY_ONLY$/m);
  assert.match(stdout, /^CODEX_CONNECTION=OK_LOCAL_ROLE_CONFIG$/m);
  assert.match(stdout, /^MONDAY_READ=OK_ISOLATED_ADAPTER$/m);
  assert.match(stdout, /^MONDAY_WRITE=OK_ISOLATED_READBACK_NO_LIVE_WRITE$/m);
  assert.match(stdout, /^GMAIL_READ=OK_ISOLATED_ADAPTER$/m);
  assert.match(stdout, /^SALES_MANAGER_TASK_RECEIVED=OK$/m);
  assert.match(stdout, /^ACK_RETURNED=OK$/m);
  assert.match(stdout, /^RESULT_RETURNED=OK$/m);
  assert.match(stdout, /^DUPLICATE_PROTECTION=OK$/m);
  assert.match(stdout, /^END_TO_END_TEST=PASS_ISOLATED$/m);
  assert.match(stdout, /^READY_FOR_REAL_TASKS=NO$/m);
  assert.match(stdout, /^EXTERNAL_SENDS=0$/m);
  assert.match(stdout, /^MONDAY_WRITES=0$/m);
  assert.match(stdout, /^SCHEDULERS_ACTIVATED=0$/m);
});

test('installed Maya task smoke accepts the UTF-8 BOM written by Windows PowerShell 5.1', async (t) => {
  const { mayaConfigPath } = await fixture(t);
  const installedConfig = JSON.parse(await readFile(mayaConfigPath, 'utf8'));
  installedConfig.identity.machineRole = 'maya-front-office';
  installedConfig.identity.primaryEngine = 'codex';
  await writeFile(mayaConfigPath, `\uFEFF${JSON.stringify(installedConfig)}`, 'utf8');

  const smokePath = resolve(REPO, '.claude/skills/ai-sales-manager/scripts/maya-task-e2e-smoke.mjs');
  const { stdout, stderr } = await execFileAsync(process.execPath, [smokePath, '--config', mayaConfigPath]);
  assert.equal(stderr, '');
  assert.match(stdout, /^END_TO_END_TEST=PASS_ISOLATED$/m);
  assert.match(stdout, /^READY_FOR_REAL_TASKS=NO$/m);
  assert.match(stdout, /^EXTERNAL_SENDS=0$/m);
  assert.match(stdout, /^MONDAY_WRITES=0$/m);
});

test('production runner reads stdin and never echoes malformed private input', () => {
  const runnerPath = resolve(
    REPO,
    '.claude/skills/ai-sales-manager/scripts/maya-task-production-runner.mjs',
  );
  const privateInput = '{"customer":"PRIVATE CUSTOMER","email":"private@example.invalid"';
  const result = spawnSync(process.execPath, [
    runnerPath,
    'prepare',
    '--config',
    resolve(REPO, '.ai-manager-data/nonexistent-config.json'),
    '--task-id',
    'synthetic-task-001',
  ], { input: privateInput, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr.trim(), 'RUNNER_STDIN_JSON_INVALID');
  assert.equal(`${result.stdout}${result.stderr}`.includes('PRIVATE CUSTOMER'), false);
  assert.equal(`${result.stdout}${result.stderr}`.includes('private@example.invalid'), false);
});

test('Maya bridge accepts a UTF-8 BOM config and keeps invalid JSON errors bounded', async (t) => {
  const { mayaConfigPath, vaultRoot } = await fixture(t);
  await mkdir(join(vaultRoot, 'AI-Sales', '_bus', 'manager-to-maya'), { recursive: true });
  await mkdir(join(vaultRoot, 'AI-Sales', '_bus', 'maya-to-manager'), { recursive: true });
  const configText = await readFile(mayaConfigPath, 'utf8');
  await writeFile(mayaConfigPath, `\uFEFF${configText}`, 'utf8');
  const queue = await readAssignedMayaTasks({ configPath: mayaConfigPath });
  assert.equal(queue.tasks.length, 0);

  await writeFile(mayaConfigPath, '{"identity":"PRIVATE_CONFIG_FRAGMENT"', 'utf8');
  await assert.rejects(
    () => readAssignedMayaTasks({ configPath: mayaConfigPath }),
    (error) => error?.message === 'MAYA_BRIDGE_JSON_INVALID'
      && !error.message.includes('PRIVATE_CONFIG_FRAGMENT'),
  );
});

test('Maya production gate reflects current control evidence and rejects an unverified workstation ACK', async (t) => {
  const readiness = evaluateMayaProductionReadiness(CURRENT_MAYA_CONTROL);
  assert.equal(readiness.ready, false);
  assert.deepEqual(readiness.blockers, [
    'MAYA_PAUSED_BY_PHASE_2',
    'MAYA_DOCUMENTED_ONLY',
    'MAYA_VERIFIED_SKILLS_MISSING',
    'MAYA_SERVICE_IDENTITY_MISSING',
    'MAYA_WHATSAPP_TELEMETRY_MISSING',
    'MAYA_EMAIL_EVIDENCE_STALE',
    'WRONG_GMAIL_PROFILE',
    'MAYA_PROACTIVE_MESSAGING_APPROVAL_PENDING',
  ]);

  const { managerConfigPath, mayaConfigPath } = await fixture(t);
  const assigned = await assignMayaSalesTask({
    configPath: managerConfigPath,
    now: NOW,
    input: {
      task_id: 'maya-sales-production-gate-001',
      monday_board_id: '2732725332',
      monday_item_id: '1234567890',
      customer_name: 'CONTROL GATE CUSTOMER',
      current_sales_status: '9. וידוא קבלת ההצעה',
      instruction: 'Check the current sales status.',
      required_action: 'CHECK_STATUS',
      priority: 'HIGH',
      monday_item_source: 'MONDAY_LIVE',
      monday_item_verified_at: NOW.toISOString(),
      test_task: false,
      control_state: CURRENT_MAYA_CONTROL,
    },
  });
  await assert.rejects(() => acknowledgeMayaSalesTask({
    configPath: mayaConfigPath,
    taskId: assigned.assignment.task_id,
    now: new Date('2026-08-21T10:01:00.000Z'),
  }), /Verified Maya Service Identity is required/i);
});

test('Maya result cannot advance state before ACK and task schema rejects fabricated routes', () => {
  const assignment = createMayaSalesTask({
    task_id: 'maya-sales-ordering-test-001',
    monday_board_id: '2732725332',
    monday_item_id: '1234567890',
    customer_name: 'ORDERING TEST CUSTOMER',
    current_sales_status: '3. המתנה לקבלת תכניות',
    instruction: 'Test ordering only.',
    required_action: 'INTERNAL_ORDERING_TEST',
    priority: 'LOW',
    monday_item_source: 'MONDAY_LIVE',
    monday_item_verified_at: NOW.toISOString(),
    test_task: true,
    control_state: CURRENT_MAYA_CONTROL,
  }, { now: NOW });
  const result = createMayaSalesTaskResult({
    assignment,
    executionState: 'MAYA_EXECUTED',
    result: 'Isolated ordering result.',
    now: new Date('2026-08-21T10:01:00.000Z'),
    executionOrigin: 'ISOLATED_TEST',
  });
  const reconciled = reconcileMayaSalesTask({ assignment, responses: [result] });
  assert.equal(reconciled.execution_state, 'ASSIGNED_TO_MAYA');
  assert.equal(reconciled.result_received, false);
  assert.deepEqual(reconciled.errors, ['MAYA_ACK_MISSING']);

  const invalid = { ...assignment, monday_board_id: '999' };
  assert.equal(validateMayaSalesTaskMessage(invalid).accepted, false);
});

test('Maya sales task JSON schema fixes the required fields and execution-state enum', async () => {
  const schema = JSON.parse(await readFile(resolve(
    REPO,
    '.claude/skills/ai-sales-manager/runtime/bus-message.schema.json',
  ), 'utf8'));
  const task = schema.$defs.mayaSalesTaskMessage;
  for (const field of [
    'task_id', 'monday_board_id', 'monday_item_id', 'customer_name', 'current_sales_status',
    'instruction', 'required_action', 'created_at', 'due_date', 'priority', 'requested_by',
    'execution_state', 'result', 'next_action', 'next_treatment_date',
  ]) assert.equal(task.required.includes(field), true, field);
  assert.deepEqual(task.properties.execution_state.enum, [
    'ASSIGNED_TO_MAYA',
    'MAYA_ACKNOWLEDGED',
    'MAYA_EXECUTED',
    'WAITING_FOR_CUSTOMER',
    'RESPONSE_RECEIVED_AND_MONDAY_UPDATED',
    'BLOCKED',
    'NEEDS_OREN_DECISION',
  ]);
  assert.deepEqual(task.properties.monday_item_source.enum, ['MONDAY_LIVE', 'ISOLATED_TEST']);
  assert.deepEqual(task.properties.action_authorization.properties.channel.enum, ['WHATSAPP', 'EMAIL']);
  assert.equal(task.properties.action_authorization.properties.approved_by.const, 'oren');
  assert.equal(task.properties.action_authorization.properties.recipient_type.const, 'CUSTOMER');
  assert.equal(task.properties.action_authorization.properties.monday_write_authorized.const, false);
  assert.throws(() => createMayaSalesTask({
    task_id: 'maya-sales-invalid-isolated-source-001',
    monday_board_id: '2732725332',
    monday_item_id: '1234567890',
    customer_name: 'SOURCE POLICY TEST',
    current_sales_status: 'INTERNAL_TEST',
    instruction: 'Reject isolated source on a production task.',
    required_action: 'INTERNAL_POLICY_TEST',
    priority: 'LOW',
    monday_item_source: 'ISOLATED_TEST',
    monday_item_verified_at: NOW.toISOString(),
    test_task: false,
    control_state: CURRENT_MAYA_CONTROL,
  }, { now: NOW }), /policy field is invalid/i);
});

test('WAITING_FOR_CUSTOMER requires a verified next-treatment Monday read-back', () => {
  const assignment = createMayaSalesTask({
    task_id: 'maya-sales-waiting-test-001',
    monday_board_id: '2732725332',
    monday_item_id: '1234567890',
    customer_name: 'WAITING TEST CUSTOMER',
    current_sales_status: '10. המתנה לקבלת אישור הלקוח להצעה',
    instruction: 'Test waiting-state reconciliation.',
    required_action: 'INTERNAL_WAITING_TEST',
    priority: 'NORMAL',
    monday_item_source: 'MONDAY_LIVE',
    monday_item_verified_at: NOW.toISOString(),
    test_task: true,
    control_state: CURRENT_MAYA_CONTROL,
  }, { now: NOW });
  const ack = createMayaSalesTaskAck({
    assignment,
    now: new Date('2026-08-21T10:01:00.000Z'),
    executionOrigin: 'ISOLATED_TEST',
  });
  const result = createMayaSalesTaskResult({
    assignment,
    executionState: 'WAITING_FOR_CUSTOMER',
    result: 'No external contact; waiting state tested in isolation.',
    nextAction: 'Check for a customer response.',
    nextTreatmentDate: '2026-08-25',
    now: new Date('2026-08-21T10:02:00.000Z'),
    executionOrigin: 'ISOLATED_TEST',
  });
  const pendingMonday = reconcileMayaSalesTask({ assignment, responses: [ack, result] });
  assert.equal(pendingMonday.execution_state, 'MAYA_EXECUTED');
  assert.deepEqual(pendingMonday.errors, ['MONDAY_READBACK_REQUIRED']);

  const verified = reconcileMayaSalesTask({
    assignment,
    responses: [ack, result],
    mondayReadback: {
      mode: 'ISOLATED_TEST',
      verified: true,
      verified_at: '2026-08-21T10:03:00.000Z',
      monday_board_id: '2732725332',
      monday_item_id: '1234567890',
      result_recorded: true,
      next_action_recorded: true,
      next_treatment_date: '2026-08-25',
    },
  });
  assert.equal(verified.execution_state, 'WAITING_FOR_CUSTOMER');
  assert.equal(verified.manager_status, 'ממתינים ללקוח');
  assert.equal(verified.completed, false);
});
test('separate read-only begin persists one ACK before review; finish preserves its actual timestamp', async t => {
  const f = await readOnlyReviewFixture(t);
  const start = await beginMayaReadOnlyReview({configPath:f.mayaConfigPath,taskId:f.assignment.task_id,evidence:f.evidence,now:NOW});
  assert.equal(start.status,'READ_ONLY_ACKNOWLEDGED');
  assert.equal((await readdir(join(f.vaultRoot,'AI-Sales','_bus','maya-to-manager'))).length,1);
  const later = new Date(NOW.getTime()+60000);
  const again = await beginMayaReadOnlyReview({configPath:f.mayaConfigPath,taskId:f.assignment.task_id,evidence:f.evidence,now:later});
  assert.equal(again.acknowledgement.event_at,start.acknowledgement.event_at);
  const finished = await reviewMayaTaskReadOnly({configPath:f.mayaConfigPath,taskId:f.assignment.task_id,evidence:f.evidence,now:later});
  assert.equal(finished.acknowledgement.event_at,start.acknowledgement.event_at);
  assert.equal(new Date(finished.result.event_at).getTime(),later.getTime());
  assert.equal((await readdir(join(f.vaultRoot,'AI-Sales','_bus','maya-to-manager'))).length,2);
});
