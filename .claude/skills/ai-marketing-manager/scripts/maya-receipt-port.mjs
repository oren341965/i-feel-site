// Read-only H03 adapter. Maya owns ACK/result; the manager merely reads them.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const MAX_MESSAGE_BYTES = 128 * 1024;
const MAX_QUEUE_FILES = 1000;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const REVIEW = 'READ_ONLY_REVIEW';
const ORIGIN = 'MAYA_WORKSTATION';

function bounded(value) {
  return typeof value === 'string' && ID.test(value);
}

function compatible(message, binding, rawTaskId) {
  return message?.task_id === rawTaskId && message.execution_mode === REVIEW
    && message.execution_origin === ORIGIN && message.test_task === false
    && message.service_identity_verified === true
    && message.service_identity_id === binding.serviceIdentityId
    && message.maya_machine_id === binding.hostId
    && message.external_actions_performed === false && message.monday_writes_performed === false
    && bounded(message.review_attempt_id) && bounded(message.message_id);
}

export async function createMayaReceiptPort({ configPath, bridge, verifyWorkerReceipt, verifyScheduledRun }) {
  if (!bridge || typeof bridge.loadMayaBridgeConfig !== 'function'
      || typeof bridge.readAssignedMayaTasks !== 'function'
      || typeof bridge.reconcileMayaSalesTask !== 'function'
      || typeof verifyWorkerReceipt !== 'function') {
    throw new TypeError('MAYA_CANONICAL_BRIDGE_AND_VERIFIER_REQUIRED');
  }
  const runtime = await bridge.loadMayaBridgeConfig(configPath);
  return async function readMayaReceipts(assignmentId, binding) {
    if (!bounded(assignmentId) || binding?.route !== 'H03' || binding.assignmentId !== assignmentId
        || binding.mode !== 'report_only' || !['manual','scheduled'].includes(binding.execution)
        || ![binding.nativeTaskId, binding.ownerAgent, binding.executorId, binding.hostId,
          binding.serviceIdentityId, binding.reviewAttemptId].every(bounded)) {
      throw new Error('MAYA_BOUND_READ_ONLY_REVIEW_REQUIRED');
    }
    if (binding.execution === 'scheduled' && (typeof verifyScheduledRun !== 'function'
        || await verifyScheduledRun(binding) !== true)) throw new Error('MAYA_BOUND_READ_ONLY_REVIEW_REQUIRED');
    const queue = await bridge.readAssignedMayaTasks({ configPath });
    const matches = queue.tasks.filter(({ task }) => task.task_id === binding.nativeTaskId);
    if (matches.length !== 1 || matches[0].task.test_task !== false || queue.warnings?.length) {
      throw new Error('MAYA_ASSIGNMENT_NOT_UNIQUE_AND_VERIFIED');
    }
    const files = (await readdir(runtime.mayaToManager, { withFileTypes: true }))
      .filter(file => file.isFile() && file.name.endsWith('.json'));
    if (files.length > MAX_QUEUE_FILES) throw new Error('MAYA_QUEUE_REVIEW_OVER_LIMIT');
    const pair = [];
    for (const file of files) {
      const bytes = await readFile(join(runtime.mayaToManager, file.name));
      if (bytes.length > MAX_MESSAGE_BYTES) throw new Error('MAYA_RECEIPT_OVER_LIMIT');
      const message = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u, ''));
      if (!compatible(message, binding, binding.nativeTaskId)
          || message.review_attempt_id !== binding.reviewAttemptId
          || !['MAYA_SALES_TASK_ACK', 'MAYA_SALES_TASK_RESULT'].includes(message.message_type)) continue;
      // The local bus file's identity assertion is not independently sufficient.
      if (await verifyWorkerReceipt({ messageDigest: createHash('sha256').update(bytes).digest('hex'), messageId: message.message_id, eventAt: message.event_at,
        taskId: binding.nativeTaskId, reviewAttemptId: binding.reviewAttemptId,
        hostId: binding.hostId, serviceIdentityId: binding.serviceIdentityId }) !== true) {
        throw new Error('MAYA_WORKER_JOURNAL_PROOF_MISSING');
      }
      pair.push(message);
    }
    const state = bridge.reconcileMayaSalesTask({ assignment: matches[0].task, responses: pair });
    const ack = pair.filter(m => m.message_type === 'MAYA_SALES_TASK_ACK');
    const result = pair.filter(m => m.message_type === 'MAYA_SALES_TASK_RESULT');
    if (ack.length > 1 || result.length > 1 || state.errors?.length ||
        (result.length && !state.read_only_review?.result_received)) {
      throw new Error('MAYA_RECEIPT_CORRELATION_FAILED');
    }
    // No verifiedEmpty flag: this port never authorizes dispatch or a retry.
    if (!ack.length || !state.read_only_review?.ack_received) return {};
    const base = { assignmentId, ownerAgent: binding.ownerAgent, executorId: binding.executorId,
      hostId: binding.hostId, mode: 'report_only', execution: binding.execution, runId: binding.reviewAttemptId };
    if (!result.length) return { ack: { ...base, at: ack[0].event_at } };
    const success = result[0].execution_state === 'MAYA_EXECUTED';
    return { ack: { ...base, at: ack[0].event_at },
      result: { ...base, at: result[0].event_at, status: success ? 'succeeded' : 'blocked',
        evidenceId: result[0].message_id, externalWrites: 0, externalSends: 0,
        ...(success ? {} : { blocker: 'MAYA_REVIEW_BLOCKED' }) } };
  };
}
