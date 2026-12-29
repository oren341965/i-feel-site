// Instrument the existing Maya runner and existing Codex heartbeat. No scheduler,
// credentials, business writer or replacement task is created here.
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {access, open, readFile, writeFile, mkdir, readdir, realpath, stat} from 'node:fs/promises';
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

// The byte window may begin inside a multibyte character or JSON record.
// Discard that incomplete record before decoding; U+FFFD would expand its size.
export function decodeOwnerRolloutWindow(buffer, offset = 0) {
  const bytes = offset > 0 ? buffer.subarray(buffer.indexOf(10) < 0 ? buffer.length : buffer.indexOf(10) + 1) : buffer;
  return new TextDecoder('utf-8', {fatal: true}).decode(bytes);
}

async function readOwnerRollout(input) {
  const directory = await realpath(join(homedir(), '.codex', 'sessions'));
  const path = await realpath(resolve(input.rolloutPath ?? ''));
  if (!path.toLowerCase().startsWith((directory + sep).toLowerCase())
      || !basename(path).endsWith('-' + OWNER + '.jsonl')) fail('MAYA_OWNER_ROLLOUT_REQUIRED');
  const handle = await open(path, 'r');
  let text;
  try {
    const size = (await handle.stat()).size, length = Math.min(size, 6 * 1024 * 1024);
    const buffer = Buffer.alloc(length); const result = await handle.read(buffer, 0, length, size - length);
    text = decodeOwnerRolloutWindow(buffer.subarray(0, result.bytesRead), size - length);
  } finally {await handle.close();}
  return text;
}

async function nativeContext(input, now) {
  const native = verifyNativeScheduledTurn(await readOwnerRollout(input), input.turnId, now);
  const lockPath = join(homedir(), 'ifeel-maya-gmail', 'worker.lock');
  const lockStat = await stat(lockPath);
  if (lockStat.size > 128 || lockStat.mtimeMs < Date.parse(native.startedAt) - 1000
      || lockStat.mtimeMs > now.getTime()) fail('MAYA_EXISTING_SESSION_LOCK_REQUIRED');
  const owner = (await readFile(lockPath, 'utf8')).trim();
  if (!/^[a-f0-9]{32}$/.test(owner)) fail('MAYA_EXISTING_SESSION_LOCK_REQUIRED');
  return {...native, lockDigest: sha(owner)};
}

export function classifyMayaTelemetryFailure(stderr, exitCode) {
  const http = stderr.match(/Management System rejected telemetry with HTTP (\d{3})/);
  if (http) return 'MAYA_TELEMETRY_HTTP_' + http[1];
  if (/CouldNotAutoloadMatchingModule|module could not be loaded/i.test(stderr)) return 'MAYA_TELEMETRY_POWERSHELL_MODULE_FAILED';
  if (/ConvertTo-SecureString|CryptographicException/.test(stderr)) return 'MAYA_TELEMETRY_DPAPI_FAILED';
  if (/credentials are not installed|MISSING_MANAGEMENT_SYSTEM_CREDENTIALS/.test(stderr)) return 'MAYA_TELEMETRY_CREDENTIALS_MISSING';
  if (/reporter is not installed/.test(stderr)) return 'MAYA_TELEMETRY_REPORTER_MISSING';
  if (/credential payload is missing|identity is not bound/.test(stderr)) return 'MAYA_TELEMETRY_IDENTITY_INVALID';
  if (/telemetry request timed out/.test(stderr)) return 'MAYA_TELEMETRY_REQUEST_TIMEOUT';
  if (/telemetry request failed/.test(stderr)) return 'MAYA_TELEMETRY_REQUEST_FAILED';
  const journal = stderr.match(/\bMANAGEMENT_JOURNAL_(INPUT_INVALID|RUN_NOT_UNIQUE|BINDING_MISMATCH|READ_FAILED|OVER_LIMIT|SHAPE_INVALID)\b/);
  if (journal) return 'MAYA_TELEMETRY_' + journal[0];
  return Number.isInteger(exitCode) && exitCode >= 0 && exitCode <= 65535
    ? 'MAYA_TELEMETRY_EXIT_' + exitCode : 'MAYA_TELEMETRY_PROCESS_FAILED';
}

export async function invokeMayaTelemetry(commandPath, args, {
  timeoutMs = 45000, spawnImpl = spawn, checkWrapper = access,
} = {}) {
  try {await checkWrapper(commandPath);} catch {fail('MAYA_TELEMETRY_WRAPPER_MISSING');}
  return new Promise((ok, no) => {
    let child;
    try {child = spawnImpl('powershell.exe', ['-NoProfile','-ExecutionPolicy','Bypass','-File',commandPath,...args],
      {windowsHide: true, stdio: ['ignore','pipe','pipe'],
        env: Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== 'psmodulepath'))});}
    catch {no(new Error('MAYA_TELEMETRY_START_FAILED')); return;}
    let output = '', stderr = '', done = false;
    const finish = (error, value) => {if (done) return; done = true; clearTimeout(timer); error ? no(error) : ok(value);};
    const timer = setTimeout(() => {child.kill(); finish(new Error('MAYA_TELEMETRY_TIMEOUT'));}, timeoutMs);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    const collect = (kind, x) => {
      if (done) return;
      if (kind === 'stdout') output += x; else stderr += x;
      if (Buffer.byteLength(output) + Buffer.byteLength(stderr) > 65536) {
        child.kill(); finish(new Error('MAYA_TELEMETRY_OUTPUT_LIMIT'));
      }
    };
    child.stdout.on('data', x => collect('stdout', x)); child.stderr.on('data', x => collect('stderr', x));
    child.once('error', () => finish(new Error('MAYA_TELEMETRY_START_FAILED')));
    child.once('close', code => {
      if (done) return;
      if (code !== 0) {finish(new Error(classifyMayaTelemetryFailure(stderr, code))); return;}
      try {
        const parsed = JSON.parse(output.replace(/^\uFEFF/, '').trim());
        if (parsed?.ok !== true) fail('MAYA_TELEMETRY_RESPONSE_INVALID');
        finish(null, parsed);
      } catch {finish(new Error('MAYA_TELEMETRY_RESPONSE_INVALID'));}
    });
  });
}

function telemetryPath() {
  if (!process.env.LOCALAPPDATA) fail('MAYA_TELEMETRY_LOCALAPPDATA_MISSING');
  return join(process.env.LOCALAPPDATA, 'I Feel','Management System','invoke-telemetry.ps1');
}

async function report(claim, suffix, status, evidenceRef, verify = false) {
  const args = ['--capability','maya-email-maintenance','--run-key',claim.reviewAttemptId + '-' + suffix,
    '--mode','report_only','--status',status,'--started-at',claim.startedAt,'--reads','1','--writes','0','--sends','0',
    '--evidence-ref',evidenceRef];
  if (status !== 'running') args.push('--finished-at', new Date().toISOString());
  if (verify) args.push('--verify-journal');
  const remaining = new Date(claim.native.startedAt).getTime() + LIMIT - Date.now();
  if (remaining <= 0) fail('MAYA_SCHEDULED_DEADLINE_EXPIRED');
  const response = await invokeMayaTelemetry(telemetryPath(), args, {timeoutMs:Math.min(45000, remaining)});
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
  const verifyFailedRun = ports.readFailedReceipt ?? readFailedReceipt;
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
      if (previous.taskId === taskId && previous.phase !== 'VERIFIED') {
        if (previous.phase !== 'FAILED_RECONCILED') fail('MAYA_PRIOR_REVIEW_RECONCILIATION_REQUIRED');
        await verifyReconciledFailure(previous, join(stateRoot,file), runtime, verifyFailedRun);
      }
    }
    const claim = {schemaVersion:1, taskId, taskDigest, reviewAttemptId, startedAt:new Date().toISOString(),
      serviceIdentityId:identity.serviceIdentityId, hostId:HOST, native, phase:'CLAIMED', safety:safe};
    try {await writeFile(claimPath, JSON.stringify(claim), {flag:'wx'});}
    catch (error) {if (error.code === 'EEXIST') fail('MAYA_REVIEW_ALREADY_CLAIMED'); throw error;}
    // A real accepted request verifies the host-bound service before any native ACK.
    try {await reportRun(claim, 'ack', 'running', 'brown:h03:identity:' + native.eventDigest);}
    catch (error) {
      const code = /^MAYA_[A-Z0-9_]{1,74}$/.test(error?.message ?? '') ? error.message : 'MAYA_TELEMETRY_FAILED';
      claim.failure = {stage:'SERVICE_PREFLIGHT', code, observedAt:new Date().toISOString()};
      await writeFile(claimPath, JSON.stringify(claim,null,2));
      throw error;
    }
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

export function verifyClosedScheduledTurn(text, claim, now = new Date()) {
  if (Buffer.byteLength(text) > 6 * 1024 * 1024) fail('MAYA_NATIVE_TURN_INVALID');
  const events = text.split(/\r?\n/).flatMap(line => {try {return [JSON.parse(line)];} catch {return [];}});
  const starts = events.filter(e => e.type === 'event_msg' && e.payload?.type === 'task_started');
  const matching = starts.filter(e => e.payload.turn_id === claim.native?.turnId);
  const complete = events.filter(e => e.type === 'event_msg' && e.payload?.type === 'task_complete'
    && e.payload.turn_id === claim.native?.turnId);
  if (matching.length !== 1 || complete.length !== 1) fail('MAYA_COMPLETED_OWNER_TURN_REQUIRED');
  const startTime = Date.parse(matching[0].timestamp), endTime = Date.parse(complete[0].timestamp);
  const native = verifyNativeScheduledTurn(JSON.stringify(matching[0]), claim.native.turnId, new Date(startTime + 1));
  if (native.ownerThreadId !== claim.native.ownerThreadId || native.eventDigest !== claim.native.eventDigest
      || native.startedAt !== claim.native.startedAt || native.trigger !== claim.native.trigger
      || !Number.isFinite(endTime) || !Number.isFinite(Date.parse(claim.startedAt)) || endTime < Date.parse(claim.startedAt)
      || Date.parse(claim.startedAt) < startTime || endTime > now.getTime()) fail('MAYA_COMPLETED_TURN_BINDING_MISMATCH');
  // A stale claim may outlive later scheduled checks. Every owner turn since
  // this attempt must be uniquely completed, ordered and inactive.
  const lifecycle = events.slice(events.indexOf(matching[0])).filter(e => e.type === 'event_msg'
    && ['task_started','task_complete'].includes(e.payload?.type));
  const seen = new Set(); let lastEnd = -Infinity;
  if (lifecycle.length % 2 !== 0) fail('MAYA_COMPLETED_OWNER_TURN_REQUIRED');
  for (let i = 0; i < lifecycle.length; i += 2) {
    const start = lifecycle[i], end = lifecycle[i+1], id = start.payload.turn_id;
    const at = Date.parse(start.timestamp), until = Date.parse(end.timestamp);
    if (start.payload.type !== 'task_started' || end.payload.type !== 'task_complete'
        || !UUID.test(id ?? '') || end.payload.turn_id !== id || seen.has(id)
        || starts.filter(e => e.payload.turn_id === id).length !== 1
        || events.filter(e => e.type === 'event_msg' && e.payload?.type === 'task_complete'
          && e.payload.turn_id === id).length !== 1
        || !Number.isFinite(at) || !Number.isFinite(until) || at < lastEnd || until < at
        || until > now.getTime()) fail('MAYA_COMPLETED_OWNER_TURN_REQUIRED');
    seen.add(id); lastEnd = until;
  }
  return {finishedAt:new Date(endTime).toISOString(), completionDigest:sha(JSON.stringify(complete[0])),
    ownerTailDigest:sha(JSON.stringify(lifecycle))};
}

async function requireNoSessionLock() {
  try {await stat(join(homedir(),'ifeel-maya-gmail','worker.lock'));}
  catch (error) {if (error.code === 'ENOENT') return; throw error;}
  fail('MAYA_RECONCILIATION_ACTIVE_SESSION');
}

async function assertNoAttemptReceipts(runtime, claim) {
  const files = (await readdir(runtime.mayaToManager)).filter(x => x.endsWith('.json'));
  if (files.length > 5000) fail('MAYA_RECONCILIATION_OUTBOX_OVER_LIMIT');
  for (const file of files) {
    const path = join(runtime.mayaToManager,file), info = await stat(path);
    if (!info.isFile() || info.size > 128 * 1024) fail('MAYA_RECONCILIATION_OUTBOX_INVALID');
    let message;
    try {message = JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/,''));}
    catch {fail('MAYA_RECONCILIATION_OUTBOX_INVALID');}
    if (message.review_attempt_id === claim.reviewAttemptId) fail('MAYA_RECONCILIATION_NATIVE_RECEIPT_EXISTS');
  }
  try {await stat(join(runtime.vaultRoot,'AI-Sales','_bus','evidence','brown-h03',claim.reviewAttemptId+'.json'));}
  catch (error) {if (error.code === 'ENOENT') return; throw error;}
  fail('MAYA_RECONCILIATION_PROOF_EXISTS');
}

function failureExpected(claim, originalDigest) {
  if (!/^[a-f0-9]{64}$/.test(originalDigest ?? '')) fail('MAYA_RECONCILIATION_DIGEST_INVALID');
  return {runKey:claim.reviewAttemptId+'-ack', hostSlug:'maya-front-office', status:'failed',
    mode:'report_only', evidenceRef:'brown:h03:failed-before-ack:sha256:'+originalDigest};
}

function requireFailureReceipt(receipt, expected) {
  if (receipt?.verified !== true || ['runKey','hostSlug','status','mode','evidenceRef'].some(k => receipt[k] !== expected[k])
      || receipt.externalWrites !== 0 || receipt.externalSends !== 0
      || !Number.isFinite(Date.parse(receipt.observedAt))
      || Math.abs(Date.now()-Date.parse(receipt.observedAt)) > 60000) fail('MAYA_RECONCILIATION_JOURNAL_MISMATCH');
  return receipt;
}

async function readFailedReceipt(claim, originalDigest) {
  const expected = failureExpected(claim,originalDigest);
  const args = ['--capability','maya-email-maintenance','--run-key',expected.runKey,'--mode',expected.mode,
    '--status','failed','--started-at','2000-01-01T00:00:00Z','--finished-at','2000-01-01T00:00:00Z',
    '--evidence-ref',expected.evidenceRef,'--journal-host',expected.hostSlug,'--read-journal'];
  const response = await invokeMayaTelemetry(telemetryPath(),args,{timeoutMs:30000});
  if (response.readOnly !== true) fail('MAYA_RECONCILIATION_JOURNAL_MISMATCH');
  return requireFailureReceipt(response.journal,expected);
}

async function inspectReceipt(runKey) {
  const args=['--capability','maya-email-maintenance','--run-key',runKey,'--mode','report_only',
    '--status','running','--started-at','2000-01-01T00:00:00Z','--journal-host','maya-front-office','--inspect-journal'];
  const response=await invokeMayaTelemetry(telemetryPath(),args,{timeoutMs:30000});
  if (response.readOnly!==true) fail('MAYA_RECONCILIATION_INSPECTION_REQUIRED');
  return response.journalInspection;
}

async function verifyNoCompletedServerReceipt(claim,originalDigest,inspect) {
  for (const suffix of ['ack','result','proof']) {
    const runKey=claim.reviewAttemptId+'-'+suffix, observed=await inspect(runKey);
    if (observed?.inspectionVerified!==true || typeof observed.found!=='boolean'
        || observed.runKey!==runKey || observed.hostSlug!=='maya-front-office'
        || !Number.isFinite(Date.parse(observed.observedAt))
        || Math.abs(Date.now()-Date.parse(observed.observedAt))>60000) fail('MAYA_RECONCILIATION_INSPECTION_REQUIRED');
    if (!observed.found) continue;
    const permittedRef=observed.status==='running' ? 'brown:h03:identity:'+claim.native.eventDigest
      : observed.status==='failed' ? failureExpected(claim,originalDigest).evidenceRef : null;
    if (suffix!=='ack' || !permittedRef || observed.evidenceRef!==permittedRef
        || observed.mode!=='report_only' || observed.externalWrites!==0 || observed.externalSends!==0) {
      fail('MAYA_RECONCILIATION_SERVER_RECEIPT_EXISTS');
    }
  }
}

async function reportFailedAttempt(claim, originalDigest, completed) {
  const expected = failureExpected(claim,originalDigest);
  const args = ['--capability','maya-email-maintenance','--run-key',expected.runKey,'--mode',expected.mode,
    '--status','failed','--started-at',claim.startedAt,'--finished-at',completed.finishedAt,
    '--reads','1','--writes','0','--sends','0','--errors','1','--evidence-ref',expected.evidenceRef,'--verify-journal'];
  const response = await invokeMayaTelemetry(telemetryPath(),args,{timeoutMs:85000});
  if (response.run?.runKey !== expected.runKey || response.run?.hostSlug !== expected.hostSlug
      || response.run?.capabilitySlug !== 'maya-email-maintenance' || response.run?.status !== 'failed') {
    fail('MAYA_RECONCILIATION_JOURNAL_MISMATCH');
  }
  return requireFailureReceipt(response.journal,expected);
}

async function verifyReconciledFailure(claim, claimPath, runtime, reader) {
  const backup = await readFile(claimPath+'.before-reconciliation');
  if (backup.length > 65536 || sha(backup) !== claim.reconciliation?.originalDigest) fail('MAYA_RECONCILIATION_BACKUP_MISMATCH');
  const original = JSON.parse(backup), restored = {...claim,phase:'CLAIMED'}; delete restored.reconciliation;
  if (original.phase !== 'CLAIMED' || JSON.stringify(original) !== JSON.stringify(restored)
      || claim.reconciliation.status !== 'FAILED_BEFORE_ACK_RECONCILED') fail('MAYA_RECONCILIATION_BACKUP_MISMATCH');
  await assertNoAttemptReceipts(runtime,claim);
  const expected = failureExpected(claim,claim.reconciliation.originalDigest);
  requireFailureReceipt(await reader(claim,claim.reconciliation.originalDigest),expected);
}

// Explicit maintenance only: preserve the original attempt and close its failure.
// Never emits an ACK, Result, scheduled proof, business action, or success receipt.
export async function reconcileMayaFailedReview({configPath,taskId,input}, ports = {}) {
  if ((ports.host ?? hostname().toLowerCase()) !== HOST) fail('MAYA_WORKSTATION_HOST_MISMATCH');
  if (!input || Object.keys(safe).some(key => input.safety?.[key] !== 0)
      || !UUID.test(input.turnId ?? '') || !/^[a-f0-9]{64}$/.test(input.claimSha256 ?? '')) fail('MAYA_RECONCILIATION_INPUT_INVALID');
  const runtime = await loadMayaBridgeConfig(configPath), identity = runtime.config.identity;
  if (identity.role !== 'maya-agent' || identity.machineId !== HOST || identity.serviceIdentityVerified !== true) fail('MAYA_SERVICE_IDENTITY_MISSING');
  const reviewAttemptId = 'brown-h03-'+input.turnId+'-'+sha(taskId).slice(0,12);
  const path = join(runtime.config.runtimeRoot,'state','maya-read-only-reviews',reviewAttemptId+'.json');
  const original = await readFile(path);
  if (original.length > 65536 || sha(original) !== input.claimSha256) fail('MAYA_RECONCILIATION_CLAIM_CHANGED');
  const claim = JSON.parse(original);
  if (claim.phase !== 'CLAIMED' || claim.ack || claim.result || claim.proofDigest || claim.attestation || claim.reconciliation
      || claim.taskId !== taskId || claim.reviewAttemptId !== reviewAttemptId || claim.hostId !== HOST
      || claim.native?.turnId !== input.turnId || claim.serviceIdentityId !== identity.serviceIdentityId
      || Object.keys(safe).some(key => claim.safety?.[key] !== 0)) fail('MAYA_RECONCILIATION_PRE_ACK_ONLY');
  const tasks = await readAssignedMayaTasks({configPath});
  const matches = tasks.tasks.filter(x => x.task.task_id === taskId);
  if (matches.length !== 1 || tasks.warnings.length || sha(JSON.stringify(matches[0].task)) !== claim.taskDigest) fail('MAYA_RECONCILIATION_ASSIGNMENT_CHANGED');
  const noLock = ports.requireNoSessionLock ?? requireNoSessionLock;
  const transcript = ports.readOwnerRollout ?? readOwnerRollout;
  await noLock();
  const completed = verifyClosedScheduledTurn(await transcript(input),claim);
  await assertNoAttemptReceipts(runtime,claim);
  await verifyNoCompletedServerReceipt(claim,input.claimSha256,ports.inspectReceipt ?? inspectReceipt);
  // Durable immutable backup also makes an uncertain terminal POST reconcilable.
  try {await writeFile(path+'.before-reconciliation',original,{flag:'wx'});}
  catch (error) {
    if (error.code !== 'EEXIST' || sha(await readFile(path+'.before-reconciliation')) !== input.claimSha256) throw error;
  }
  const expected = failureExpected(claim,input.claimSha256);
  const receipt = await (ports.reportFailedAttempt ?? reportFailedAttempt)(claim,input.claimSha256,completed);
  requireFailureReceipt(receipt,expected);
  await noLock();
  const after = verifyClosedScheduledTurn(await transcript(input),claim);
  if (after.completionDigest !== completed.completionDigest || after.ownerTailDigest !== completed.ownerTailDigest
      || sha(await readFile(path)) !== input.claimSha256) fail('MAYA_RECONCILIATION_CLAIM_CHANGED');
  await assertNoAttemptReceipts(runtime,claim);
  claim.phase = 'FAILED_RECONCILED';
  claim.reconciliation = {status:'FAILED_BEFORE_ACK_RECONCILED',originalDigest:input.claimSha256,
    ...completed,receipt,observedAt:new Date().toISOString(),businessTaskCompleted:false};
  await writeFile(path,JSON.stringify(claim,null,2));
  return {status:'FAILED_BEFORE_ACK_RECONCILED',task_id:taskId,reviewAttemptId,safety:safe,
    scheduled_worker_verified:false,business_task_completed:false};
}
