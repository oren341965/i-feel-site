import {createHash} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';
import * as canonicalBridge from '../../ai-sales-manager/scripts/maya-vault-bridge.mjs';
import {readManagedJournal} from '../../ai-sales-manager/scripts/run-morning-managed.mjs';
import {createMayaReceiptPort} from './maya-receipt-port.mjs';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const HOST = 'desktop-3lu7bmr';
const OWNER = '01a075bf-6ea8-71b3-b8e0-c0f5e18d76af';
const HEX = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
export function validateMayaWorkerProof(record, {serviceIdentityId, now = new Date()}) {
  const p = record?.proof;
  if (!p || p.type !== 'BROWN_MAYA_READ_ONLY_EVIDENCE' || p.schemaVersion !== 1 || p.route !== 'H03'
      || !HEX.test(record.digest ?? '') || sha(JSON.stringify(p)) !== record.digest
      || p.hostId !== HOST || p.serviceIdentityId !== serviceIdentityId
      || !ID.test(p.taskId ?? '') || !ID.test(p.reviewAttemptId ?? '') || !HEX.test(p.taskDigest ?? '')
      || p.native?.ownerThreadId !== OWNER || !UUID.test(p.native?.turnId ?? '')
      || p.native?.trigger !== 'automation_heartbeat_scheduled'
      || !HEX.test(p.native?.eventDigest ?? '') || !HEX.test(p.native?.lockDigest ?? '')
      || p.businessTaskCompleted !== false || p.qualifiedLeadCount !== null
      || ['externalSends','gmailMutations','mondayWrites'].some(k => p.safety?.[k] !== 0)) throw new Error('MAYA_WORKER_PROOF_INVALID');
  if (p.reviewAttemptId !== 'brown-h03-' + p.native.turnId + '-' + sha(p.taskId).slice(0,12)) throw new Error('MAYA_WORKER_PROOF_INVALID');
  const times = [p.native.startedAt,p.ack?.eventAt,p.result?.eventAt,p.finishedAt].map(Date.parse);
  if (times.some(t => !Number.isFinite(t)) || times.some((t,i) => i && t < times[i-1])
      || times[3] - times[0] >= 600000 || times[3] > now.getTime()
      || now.getTime() - times[3] > 36*3600000) throw new Error('MAYA_WORKER_PROOF_STALE_OR_OUT_OF_ORDER');
  for (const [kind, m] of [['ack',p.ack],['result',p.result]]) {
    const status = kind === 'ack' || m.executionState === 'MAYA_EXECUTED' ? 'succeeded' : 'blocked';
    if (!ID.test(m?.messageId ?? '') || !HEX.test(m?.messageDigest ?? '')
        || m.telemetry?.runKey !== p.reviewAttemptId + '-' + kind
        || m.telemetry?.evidenceRef !== 'brown:h03:' + kind + ':sha256:' + m.messageDigest
        || m.telemetry?.status !== status
        || (kind === 'ack' ? m.executionState !== 'MAYA_ACKNOWLEDGED' : !['MAYA_EXECUTED','BLOCKED'].includes(m.executionState))) {
      throw new Error('MAYA_WORKER_MESSAGE_PROOF_INVALID');
    }
  }
  if (record.attestation?.runKey !== p.reviewAttemptId + '-proof'
      || record.attestation?.evidenceRef !== 'brown:h03:proof:sha256:' + record.digest
      || record.attestation?.status !== p.result.telemetry.status) throw new Error('MAYA_WORKER_ATTESTATION_INVALID');
  return p;
}
export async function readBrownMayaEvidence({configPath, telemetryCommandPath, serviceIdentityId, now = new Date(),
  journalReader = readManagedJournal, bridge = canonicalBridge}) {
  const runtime = await bridge.loadMayaBridgeConfig(configPath);
  const directory = join(runtime.vaultRoot,'AI-Sales','_bus','evidence','brown-h03');
  let names;
  try {names = (await readdir(directory)).filter(n => n.endsWith('.json'));} catch (e) {if (e.code === 'ENOENT') return {route:'H03',status:'MAYA_HOST_RECEIPT_REQUIRED'}; throw e;}
  if (!names.length) return {route:'H03',status:'MAYA_HOST_RECEIPT_REQUIRED'};
  if (names.length > 1000) throw new Error('MAYA_PROOF_LEDGER_OVER_LIMIT');
  const records = [];
  for (const name of names) {
    const bytes = await readFile(join(directory,name));
    if (bytes.length > 65536) throw new Error('MAYA_PROOF_LEDGER_OVER_LIMIT');
    records.push(JSON.parse(bytes.toString('utf8')));
  }
  // Inspect the latest attempt even if blocked; never silently choose an older success.
  records.sort((a,b) => String(b.proof?.native?.startedAt).localeCompare(String(a.proof?.native?.startedAt)));
  const record = records[0], proof = validateMayaWorkerProof(record,{serviceIdentityId,now});
  const queue = await bridge.readAssignedMayaTasks({configPath});
  const native = queue.tasks.filter(x => x.task.task_id === proof.taskId);
  if (native.length !== 1 || sha(JSON.stringify(native[0].task)) !== proof.taskDigest) throw new Error('MAYA_TASK_SNAPSHOT_CHANGED');
  const verifyJournal = async telemetry => {
    const expected = {runKey:telemetry.runKey,hostSlug:'maya-front-office',status:telemetry.status,
      mode:'report_only',evidenceRef:telemetry.evidenceRef};
    const journal = await journalReader(expected,{telemetryCommandPath});
    if (journal?.verified !== true || Object.keys(expected).some(key => journal[key] !== expected[key])) {
      throw new Error('MAYA_JOURNAL_READBACK_MISMATCH');
    }
    return journal;
  };
  await verifyJournal(record.attestation);
  const verified = new Set();
  const port = await createMayaReceiptPort({configPath,bridge,
    verifyScheduledRun:async binding => binding.reviewAttemptId === proof.reviewAttemptId,
    verifyWorkerReceipt:async input => {
      const m = [proof.ack,proof.result].find(x => x.messageId === input.messageId);
      if (!m || m.messageDigest !== input.messageDigest || m.eventAt !== input.eventAt
          || input.reviewAttemptId !== proof.reviewAttemptId || input.taskId !== proof.taskId) return false;
      await verifyJournal(m.telemetry); verified.add(m.messageId); return true;
    }});
  const receipts = await port(proof.reviewAttemptId,{assignmentId:proof.reviewAttemptId,route:'H03',mode:'report_only',
    execution:'scheduled',nativeTaskId:proof.taskId,ownerAgent:'ai-marketing-manager',executorId:'maya-agent',
    hostId:HOST,serviceIdentityId,reviewAttemptId:proof.reviewAttemptId});
  if (!receipts.result || verified.size !== 2) throw new Error('MAYA_NATIVE_ACK_RESULT_REQUIRED');
  return {route:'H03',status:receipts.result.status === 'succeeded' ? 'MAYA_SCHEDULED_REVIEW_VERIFIED' : 'MAYA_REVIEW_BLOCKED',
    assignmentId:proof.taskId, reviewAttemptId:proof.reviewAttemptId,trigger:proof.native.trigger,
    startedAt:proof.native.startedAt,finishedAt:proof.finishedAt,proofDigest:record.digest,
    journalVerifiedAt:new Date().toISOString(),businessTaskCompleted:false,qualifiedLeadCount:null,externalWrites:0,externalSends:0};
}
