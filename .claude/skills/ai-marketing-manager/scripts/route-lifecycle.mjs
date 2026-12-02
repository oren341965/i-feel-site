// Brown coordinates the existing runtime. This module never creates a queue,
// scheduler, identity, customer record, or publication. Ports must be bound to
// the approved control plane by the existing caller, not by intake content.
export const ROUTES = Object.freeze(Array.from({ length: 15 }, (_, i) =>
  i < 5 ? `H0${i + 1}` : `V${String(i - 4).padStart(2, '0')}`));
const TERMINAL = new Set(['succeeded', 'blocked', 'failed']);
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const formId = (x) => typeof x === 'string' && ID.test(x);
const instant = (x) => typeof x === 'string' && /T.*(?:Z|[+-]\d\d:\d\d)$/u.test(x) ? Date.parse(x) : NaN;

function validAssignment(a, route) {
  return a?.route === route && formId(a.id) && formId(a.ownerAgent)
    && formId(a.intentId) && a.mode === 'report_only'
    && Number.isFinite(instant(a.assignedAt)) && Number.isFinite(instant(a.dueAt))
    && instant(a.dueAt) >= instant(a.assignedAt);
}

function receiptMatches(receipt, assignment, binding, now) {
  return receipt?.assignmentId === assignment.id
    && receipt.ownerAgent === assignment.ownerAgent
    && receipt.executorId === binding.executorId
    && receipt.hostId === binding.hostId
    && receipt.mode === 'report_only'
    && formId(receipt.runId)
    && instant(receipt.at) >= instant(assignment.assignedAt)
    && instant(receipt.at) <= now;
}

export function assessRoute({ route, assignment, binding, ack, result, now }) {
  if (!validAssignment(assignment, route)) return { route, state: 'BLOCKED_NO_ASSIGNMENT' };
  const base = { route, assignmentId: assignment.id, dueAt: assignment.dueAt, ownerAgent: assignment.ownerAgent };
  if (!binding || binding.mode !== 'report_only' || binding.ownerAgent !== assignment.ownerAgent ||
      !formId(binding.executorId) || !formId(binding.hostId)) {
    return { ...base, state: 'BLOCKED_NO_AUTHORIZED_EXECUTOR' };
  }
  if (!receiptMatches(ack, assignment, binding, now)) return {
    ...base, state: now >= instant(assignment.dueAt) ? 'BLOCKED_ACK_OVERDUE' : 'AWAITING_ACK'
  };
  const known = { ...base, runId: ack.runId, acknowledgedAt: ack.at };
  if (result == null) return { ...known, state: 'ACKNOWLEDGED' };
  if (!receiptMatches(result, assignment, binding, now) || result.runId !== ack.runId ||
      instant(result.at) < instant(ack.at) || !TERMINAL.has(result.status) ||
      result.externalWrites !== 0 || result.externalSends !== 0 ||
      !formId(result.evidenceId) || (result.status !== 'succeeded' && !formId(result.blocker))) {
    return { ...known, state: 'BLOCKED_INVALID_RESULT' };
  }
  const manual = binding.execution === 'manual' || ack.execution === 'manual' || result.execution === 'manual';
  const unattended = binding.execution === 'unattended' && ack.execution === 'unattended'
    && result.execution === 'unattended';
  if (!manual && !unattended) return { ...known, state: 'BLOCKED_EXECUTION_CLASS_UNVERIFIED' };
  return {
    ...known, finishedAt: result.at, evidenceId: result.evidenceId,
    state: result.status === 'succeeded' ? (manual ? 'MANUAL_PILOT' : 'AUTONOMOUS_VERIFIED')
      : (result.status === 'blocked' ? 'EXECUTOR_BLOCKED' : 'EXECUTOR_FAILED'),
    ...(result.blocker ? { blocker: result.blocker } : {}),
  };
}

// Existing source provides assignments; the approved executor registry and
// authenticated journal are independent ports. Dispatch only once through a
// caller-provided adapter with durable idempotency for the exact assignment.
// Transport acceptance is not an acknowledgement. Always read back afresh.
export async function runBrownRoutes({
  assignments, resolveBinding, readReceipts, dispatchExisting, now, clock = Date.now, enableDispatch = false
}) {
  const fixedNow = now !== undefined;
  now ??= clock();
  const freshTime = () => fixedNow ? now : clock();
  if (!Array.isArray(assignments) || !Number.isFinite(now) ||
      typeof resolveBinding !== 'function' || typeof readReceipts !== 'function') {
    throw new TypeError('BROWN_TRUSTED_PORTS_REQUIRED');
  }
  const ids = new Map();
  const intents = new Map();
  for (const row of assignments) {
    if (formId(row?.id)) ids.set(row.id, (ids.get(row.id) ?? 0) + 1);
    if (formId(row?.intentId)) intents.set(row.intentId, (intents.get(row.intentId) ?? 0) + 1);
  }
  const rows = [];
  const usedExecutors = new Set();
  const usedRuns = new Set();
  for (const route of ROUTES) {
    const open = assignments.filter(a => a?.route === route);
    const assignment = open[0];
    if (open.length > 1 || ids.get(assignment?.id) > 1 || intents.get(assignment?.intentId) > 1) {
      rows.push({ route, state: 'BLOCKED_DUPLICATE_ASSIGNMENT' });
      continue;
    }
    if (!validAssignment(assignment, route) || instant(assignment.assignedAt) > now) {
      rows.push({ route, state: 'BLOCKED_NO_ASSIGNMENT' });
      continue;
    }
    try {
      const binding = await resolveBinding(route, assignment.ownerAgent);
      const base = assessRoute({ route, assignment, binding, now });
      if (base.state === 'BLOCKED_NO_AUTHORIZED_EXECUTOR') {
        rows.push(base);
        continue;
      }
      let receipts = await readReceipts(assignment.id, binding);
      if (enableDispatch && typeof dispatchExisting === 'function' &&
          binding.durableIdempotency === true && receipts?.verifiedEmpty === true &&
          !receipts.ack && !receipts.result && now < instant(assignment.dueAt) &&
          ['manual','unattended'].includes(binding.execution)) {
        await dispatchExisting({ assignment, binding, idempotencyKey: assignment.id });
        receipts = await readReceipts(assignment.id, binding);
      }
      const row = assessRoute({ route, assignment, binding, now: freshTime(), ack: receipts?.ack, result: receipts?.result });
      // One central run and one registered executor cannot inflate the count of
      // separate autonomous routes. Distinct tasks need distinct run evidence.
      if (row.state === 'AUTONOMOUS_VERIFIED' &&
          (usedExecutors.has(binding.executorId) || usedRuns.has(row.runId))) {
        rows.push({ ...row, state: 'BLOCKED_SHARED_EXECUTION' });
        continue;
      }
      if (row.state === 'AUTONOMOUS_VERIFIED') {
        usedExecutors.add(binding.executorId);
        usedRuns.add(row.runId);
      }
      rows.push(row);
    } catch {
      // An ambiguous transport outcome must not trigger an automatic second send.
      rows.push({ route, assignmentId: assignment.id, state: 'BLOCKED_CHECK_EXISTING_RUN' });
    }
  }
  return {
    rows, verifiedAutonomous: rows.filter(r => r.state === 'AUTONOMOUS_VERIFIED').length,
    manualPilots: rows.filter(r => r.state === 'MANUAL_PILOT').length,
  };
}
