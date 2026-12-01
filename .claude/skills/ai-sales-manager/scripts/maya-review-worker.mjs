// Instrument the existing Maya runner and existing Codex heartbeat. No scheduler,
// credentials, business writer or replacement task is created here.
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {open, readFile, writeFile, mkdir, readdir, realpath, stat} from 'node:fs/promises';
import {join, resolve, basename, sep} from 'node:path';
import {hostname, homedir} from 'node:os';
import {loadMayaBridgeConfig, readAssignedMayaTasks, beginMayaReadOnlyReview, reviewMayaTaskReadOnly} from './maya-vault-bridge.mjs';
const HOST = 'desktop-3lu7bmr';
const OWNER = '01a075bf-6ea8-71b3-b8e0-c0f5e18d76af';
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sha = value => createHash('sha256').update(value).digest('hex');
const safe = {externalSends: 0, gmailMutations: 0, mondayWrites: 0};
const LIMIT = 600000;
const fail = code => {throw new Error(code);};

export function verifyNativeScheduledTurn(text, turnId, now = new Date()) {
  if (!UUID.test(turnId ?? '') || Buffer.byteLength(text) > 6 * 1024 * 1024) fail('MAYA_NATIVE_TURN_INVALID');
  const events = text.split(/\r?\n/).flatMap(line => {try {return [JSON.parse(line)];} catch {return [];}});
  const starts = events.filter(e => e.type === 'event_msg' && e.payload?.type === 'task_started');
  const current = starts.at(-1);
  if (!current || current.payload.turn_id !== turnId
      || current.payload.turn_attribution?.turn_trigger !== 'automation_heartbeat_scheduled'
      || current.payload.turn_attribution?.turn_id !== turnId
      || events.some(e => e.type === 'event_msg' && e.payload?.type === 'task_complete' && e.payload.turn_id === turnId)) {
    fail('MAYA_ACTIVE_SCHEDULED_TURN_REQUIRED');
  }
  const age = now.getTime() - new Date(current.timestamp).getTime();
  if (!Number.isFinite(age) || age < 0 || age >= LIMIT) fail('MAYA_SCHEDULED_DEADLINE_EXPIRED');
  return {ownerThreadId: OWNER, turnId, trigger: 'automation_heartbeat_scheduled',
    startedAt: new Date(current.timestamp).toISOString(), eventDigest: sha(JSON.stringify(current))};
}

async function nativeContext(input, now) {
  const directory = await realpath(join(homedir(), '.codex', 'sessions'));
  const path = await realpath(resolve(input.rolloutPath ?? ''));
  if (!path.toLowerCase().startsWith((directory + sep).toLowerCase())
      || !basename(path).endsWith('-' + OWNER + '.jsonl')) fail('MAYA_OWNER_ROLLOUT_REQUIRED');
  const handle = await open(path, 'r');
  let text;
  try {
    const size = (await handle.stat()).size, length = Math.min(size, 6 * 1024 * 1024);
    const buffer = Buffer.alloc(length); const result = await handle.read(buffer, 0, length, size - length);
    text = buffer.subarray(0, result.bytesRead).toString('utf8');
  } finally {await handle.close();}
  const native = verifyNativeScheduledTurn(text, input.turnId, now);
  const lockPath = join(homedir(), 'ifeel-maya-gmail', 'worker.lock');
  const lockStat = await stat(lockPath);
  if (lockStat.size > 128 || lockStat.mtimeMs < Date.parse(native.startedAt) - 1000
      || lockStat.mtimeMs > now.getTime()) fail('MAYA_EXISTING_SESSION_LOCK_REQUIRED');
  const owner = (await readFile(lockPath, 'utf8')).trim();
  if (!/^[a-f0-9]{32}$/.test(owner)) fail('MAYA_EXISTING_SESSION_LOCK_REQUIRED');
  return {...native, lockDigest: sha(owner)};
}

function invoke(commandPath, args, timeoutMs = 45000) {
  return new Promise((ok, no) => {
    const child = spawn('powershell.exe', ['-NoProfile','-ExecutionPolicy','Bypass','-File',commandPath,...args],
      {windowsHide: true, stdio: ['ignore','pipe','pipe']});
    let output = '', done = false;
    const finish = (error, value) => {if (done) return; done = true; clearTimeout(timer); error ? no(error) : ok(value);};
    const timer = setTimeout(() => {child.kill(); finish(new Error('MAYA_TELEMETRY_TIMEOUT'));}, timeoutMs);
    child.stderr.resume(); child.stdout.setEncoding('utf8');
    child.stdout.on('data', x => {output += x; if (Buffer.byteLength(output) > 65536) {child.kill(); finish(new Error('MAYA_TELEMETRY_OUTPUT_LIMIT'));}});
    child.once('error', () => finish(new Error('MAYA_TELEMETRY_START_FAILED')));
    child.once('close', code => {
      try {if (code !== 0) fail('MAYA_SERVICE_AUTHENTICATION_FAILED');
        const parsed = JSON.parse(output); if (parsed.ok !== true) fail('MAYA_SERVICE_AUTHENTICATION_FAILED');
        finish(null, parsed);
      } catch (error) {finish(error);}
    });
  });
}

async function report(claim, suffix, status, evidenceRef, verify = false) {
  const args = ['--capability','maya-email-maintenance','--run-key',claim.reviewAttemptId + '-' + suffix,
    '--mode','report_only','--status',status,'--started-at',claim.startedAt,'--reads','1','--writes','0','--sends','0',
    '--evidence-ref',evidenceRef];
  if (status !== 'running') args.push('--finished-at', new Date().toISOString());
  if (verify) args.push('--verify-journal');
  const remaining = new Date(claim.native.startedAt).getTime() + LIMIT - Date.now();
  if (remaining <= 0) fail('MAYA_SCHEDULED_DEADLINE_EXPIRED');
  const response = await invoke(join(process.env.LOCALAPPDATA, 'I Feel','Management System','invoke-telemetry.ps1'), args, Math.min(45000, remaining));
  if (response.run?.hostSlug !== 'maya-front-office' || response.run?.capabilitySlug !== 'maya-email-maintenance'
      || response.run?.runKey !== claim.reviewAttemptId + '-' + suffix || response.run?.status !== status
      || (verify && response.journal?.verified !== true)) fail('MAYA_AUTHENTICATED_RECEIPT_MISMATCH');
  return {runId: response.run.id, runKey: response.run.runKey, status, evidenceRef,
    ...(verify ? {journal: response.journal} : {})};
}

async function messageRecord(path, expectedType, claim) {
  const bytes = await readFile(path);
  if (bytes.length > 128 * 1024) fail('MAYA_RECEIPT_OVER_LIMIT');
  const m = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  if (m.message_type !== expectedType || m.task_id !== claim.taskId || m.review_attempt_id !== claim.reviewAttemptId
      || m.execution_mode !== 'READ_ONLY_REVIEW' || m.execution_origin !== 'MAYA_WORKSTATION'
      || m.service_identity_id !== claim.serviceIdentityId || m.maya_machine_id !== HOST
      || m.service_identity_verified !== true || m.test_task !== false
      || m.external_actions_performed !== false || m.monday_writes_performed !== false) fail('MAYA_RECEIPT_BINDING_MISMATCH');
  return {messageId:m.message_id, messageDigest:sha(bytes), eventAt:m.event_at, executionState:m.execution_state};
}

export async function runMayaReadOnlyWorkerCommand({command, configPath, taskId, input}, ports = {}) {
  const readNative = ports.nativeContext ?? nativeContext;
  const reportRun = ports.report ?? report;
  const beginReview = ports.beginReview ?? beginMayaReadOnlyReview;
  const finishReview = ports.finishReview ?? reviewMayaTaskReadOnly;
  const currentHost = ports.host ?? hostname().toLowerCase();
  if (!['begin-review','finish-review'].includes(command) || currentHost !== HOST) fail('MAYA_WORKSTATION_HOST_MISMATCH');
  if (!input || Object.keys(safe).some(key => input.safety?.[key] !== 0)) fail('MAYA_READ_ONLY_ZERO_ACTION_EVIDENCE_REQUIRED');
  const runtime = await loadMayaBridgeConfig(configPath), identity = runtime.config.identity;
  if (identity.role !== 'maya-agent' || identity.machineId !== HOST || identity.serviceIdentityVerified !== true
      || !/^[a-z0-9-]{3,100}$/.test(identity.serviceIdentityId ?? '')) fail('MAYA_SERVICE_IDENTITY_MISSING');
  const native = await readNative(input, new Date());
  const recheckNative = async () => {
    const current = await readNative(input, new Date());
    if (current.eventDigest !== native.eventDigest || current.lockDigest !== native.lockDigest) fail('MAYA_REVIEW_SESSION_CHANGED');
  };
  const reviewAttemptId = 'brown-h03-' + native.turnId + '-' + sha(taskId).slice(0,12);
  const stateRoot = join(runtime.config.runtimeRoot, 'state', 'maya-read-only-reviews');
  await mkdir(stateRoot, {recursive:true});
  const claimPath = join(stateRoot, reviewAttemptId + '.json');
  const tasks = await readAssignedMayaTasks({configPath});
  const matches = tasks.tasks.filter(x => x.task.task_id === taskId);
  if (matches.length !== 1 || tasks.warnings.length) fail('MAYA_ASSIGNMENT_NOT_UNIQUE_AND_VERIFIED');
  const taskDigest = sha(JSON.stringify(matches[0].task));
  const evidenceIdentity = () => ({verified:true, serviceIdentityId:identity.serviceIdentityId,
    machineId:HOST, verifiedAt:new Date().toISOString()});
  if (command === 'begin-review') {
    const files = (await readdir(stateRoot)).filter(x => x.endsWith('.json'));
    if (files.length > 1000) fail('MAYA_REVIEW_LEDGER_OVER_LIMIT');
    for (const file of files) {
      const bytes = await readFile(join(stateRoot,file)); if (bytes.length > 65536) fail('MAYA_REVIEW_LEDGER_OVER_LIMIT');
      const previous = JSON.parse(bytes);
      if (previous.taskId === taskId && previous.phase !== 'VERIFIED') fail('MAYA_PRIOR_REVIEW_RECONCILIATION_REQUIRED');
    }
    const claim = {schemaVersion:1, taskId, taskDigest, reviewAttemptId, startedAt:new Date().toISOString(),
      serviceIdentityId:identity.serviceIdentityId, hostId:HOST, native, phase:'CLAIMED', safety:safe};
    try {await writeFile(claimPath, JSON.stringify(claim), {flag:'wx'});}
    catch (error) {if (error.code === 'EEXIST') fail('MAYA_REVIEW_ALREADY_CLAIMED'); throw error;}
    // A real accepted request verifies the host-bound service before any native ACK.
    await reportRun(claim, 'ack', 'running', 'brown:h03:identity:' + native.eventDigest);
    await recheckNative();
    const result = await beginReview({configPath, taskId,
      evidence:{identity:evidenceIdentity(), reviewAttemptId, safety:safe}});
    const ack = await messageRecord(result.ackWrite.path, 'MAYA_SALES_TASK_ACK', claim);
    const telemetry = await reportRun(claim, 'ack', 'succeeded', 'brown:h03:ack:sha256:' + ack.messageDigest, true);
    claim.ack = {...ack, telemetry}; claim.phase = 'ACKNOWLEDGED';
    await writeFile(claimPath, JSON.stringify(claim,null,2));
    return {status:'READ_ONLY_ACKNOWLEDGED', task_id:taskId, reviewAttemptId, deadlineAt:
      new Date(new Date(native.startedAt).getTime()+LIMIT).toISOString(), safety:safe, business_task_completed:false};
  }
  const claim = JSON.parse(await readFile(claimPath,'utf8'));
  if (claim.phase !== 'ACKNOWLEDGED' || claim.taskId !== taskId || claim.taskDigest !== taskDigest
      || claim.reviewAttemptId !== reviewAttemptId || claim.serviceIdentityId !== identity.serviceIdentityId
      || claim.native.lockDigest !== native.lockDigest || claim.native.eventDigest !== native.eventDigest) fail('MAYA_REVIEW_CLAIM_MISMATCH');
  if (input.monday?.verified === true && (!Number.isFinite(Date.parse(input.monday.verifiedAt))
      || Date.parse(input.monday.verifiedAt) < Date.parse(claim.ack.eventAt)
      || Date.parse(input.monday.verifiedAt) > Date.now())) fail('MAYA_SOURCE_MUST_FOLLOW_ACK');
  // Mark the attempt before writing a Result; an uncertain outcome cannot be retried as a new turn.
  claim.phase = 'FINISHING'; await writeFile(claimPath, JSON.stringify(claim,null,2));
  const result = await finishReview({configPath, taskId,
    evidence:{...input, taskId, reviewAttemptId, identity:evidenceIdentity(), safety:safe}});
  if (result.duplicate) fail('MAYA_REVIEW_RESULT_RECONCILIATION_REQUIRED');
  const receipt = await messageRecord(result.resultWrite.path, 'MAYA_SALES_TASK_RESULT', claim);
  if (new Date(receipt.eventAt) < new Date(claim.ack.eventAt)) fail('MAYA_ACK_RESULT_ORDER_INVALID');
  const resultTelemetry = await reportRun(claim, 'result', receipt.executionState === 'MAYA_EXECUTED' ? 'succeeded' : 'blocked',
    'brown:h03:result:sha256:' + receipt.messageDigest, true);
  await recheckNative();
  const proof = {schemaVersion:1, type:'BROWN_MAYA_READ_ONLY_EVIDENCE', route:'H03', taskId, taskDigest,
    reviewAttemptId, hostId:HOST, serviceIdentityId:identity.serviceIdentityId, native,
    ack:claim.ack, result:{...receipt,telemetry:resultTelemetry}, safety:safe,
    finishedAt:new Date().toISOString(), businessTaskCompleted:false, qualifiedLeadCount:null};
  const digest = sha(JSON.stringify(proof));
  const attestation = await reportRun(claim, 'proof', receipt.executionState === 'MAYA_EXECUTED' ? 'succeeded' : 'blocked',
    'brown:h03:proof:sha256:' + digest, true);
  await recheckNative();
  const directory = join(runtime.vaultRoot,'AI-Sales','_bus','evidence','brown-h03');
  await mkdir(directory,{recursive:true});
  await writeFile(join(directory,reviewAttemptId+'.json'), JSON.stringify({proof,digest,attestation},null,2), {flag:'wx'});
  claim.phase = 'VERIFIED'; claim.proofDigest = digest; claim.attestation = attestation;
  await writeFile(claimPath,JSON.stringify(claim,null,2));
  return {status:result.status,task_id:taskId,reviewAttemptId,proofDigest:digest,safety:safe,business_task_completed:false};
}
