import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';

const CAPABILITY_SLUG = 'ai-sales-manager';
const DEFAULT_TELEMETRY_TIMEOUT_MS = 75_000;

export function defaultTelemetryCommandPath(environment = process.env) {
  const localAppData = environment.LOCALAPPDATA;
  if (!localAppData) throw new Error('LOCALAPPDATA is unavailable; management telemetry cannot be located.');
  return resolve(localAppData, 'I Feel', 'Management System', 'invoke-telemetry.ps1');
}

export function runPowerShell(commandPath, argumentsList, {
  spawnImpl = spawn,
  timeoutMs = DEFAULT_TELEMETRY_TIMEOUT_MS,
} = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawnImpl('powershell.exe', [
      '-NoProfile',
      '-ExecutionPolicy', 'Bypass',
      '-File', commandPath,
      ...argumentsList,
    ], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      // Windows PowerShell must discover its own modules. A PowerShell Core
      // parent can otherwise make Microsoft.PowerShell.Security fail to load
      // before the existing DPAPI wrapper ever reads its credentials.
      env: Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== 'psmodulepath')),
    });
    let stdout = '';
    let settled = false;
    const settle = (callback) => {
      if (settled) return false;
      settled = true;
      clearTimeout(timer);
      callback();
      return true;
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      rejectPromise(new Error(`Management telemetry timed out after ${timeoutMs} ms.`));
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.resume();
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.once('error', (error) => settle(() => rejectPromise(error)));
    child.once('close', (code) => {
      if (code !== 0) {
        settle(() => rejectPromise(new Error(`Management telemetry command failed with exit code ${code}.`)));
        return;
      }
      try {
        const output = JSON.parse(stdout.trim());
        settle(() => resolvePromise(output));
      } catch {
        settle(() => rejectPromise(new Error('Management telemetry returned an invalid response.')));
      }
    });
  });
}

export async function readManagedJournal(expected, {telemetryCommandPath} = {}) {
  const commandPath = telemetryCommandPath ?? defaultTelemetryCommandPath();
  const args = ['--capability', CAPABILITY_SLUG, '--run-key', expected.runKey,
    '--mode', expected.mode, '--status', expected.status, '--started-at', '2000-01-01T00:00:00Z',
    '--finished-at', '2000-01-01T00:00:00Z', '--evidence-ref', expected.evidenceRef,
    '--journal-host', expected.hostSlug, '--read-journal'];
  const response = await runPowerShell(commandPath, args, {timeoutMs:30000});
  const proof = response?.journal;
  if (response?.ok !== true || response.readOnly !== true || proof?.verified !== true
      || ['runKey','hostSlug','status','mode','evidenceRef'].some(key => proof[key] !== expected[key])
      || proof.externalWrites !== 0 || proof.externalSends !== 0
      || !Number.isFinite(Date.parse(proof.observedAt))
      || Math.abs(Date.now() - Date.parse(proof.observedAt)) > 60000) {
    throw new Error('MANAGEMENT_JOURNAL_BINDING_MISMATCH');
  }
  return proof;
}

export async function reportManagedRun(envelope, { telemetryCommandPath } = {}) {
  const commandPath = telemetryCommandPath ?? defaultTelemetryCommandPath();
  await access(commandPath);
  const argumentsList = [
    '--capability', CAPABILITY_SLUG,
    '--run-key', envelope.runKey,
    '--mode', 'live_read_only',
    '--status', envelope.status,
    '--started-at', envelope.startedAt,
    '--reads', String(envelope.reads ?? 0),
    '--writes', '0',
    '--sends', '0',
    '--retries', '0',
    '--errors', String(envelope.errors ?? 0),
    '--evidence-ref', envelope.evidenceRef,
  ];
  if (envelope.finishedAt) argumentsList.push('--finished-at', envelope.finishedAt);
  return runPowerShell(commandPath, argumentsList);
}

