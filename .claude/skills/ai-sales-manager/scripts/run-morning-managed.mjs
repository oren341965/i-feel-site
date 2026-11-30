#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMorningDryRun } from './morning-run.mjs';
import { classifyMorningFailure } from './morning-failure.mjs';

const CAPABILITY_SLUG = 'ai-sales-manager';
const DEFAULT_CONFIG = fileURLToPath(new URL('../runtime/config.example.json', import.meta.url));
const DEFAULT_TIMEZONE = 'Asia/Jerusalem';
const DEFAULT_TELEMETRY_TIMEOUT_MS = 75_000;
const RUN_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{3,159}$/;

function parseArgs(argv) {
  let configPath = DEFAULT_CONFIG;
  let telemetryCommandPath;
  let runKey;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const value = argv[index + 1];
    if (!value) throw new Error(`Unknown or incomplete argument: ${argument}`);
    if (argument === '--config') configPath = resolve(value);
    else if (argument === '--telemetry-command') telemetryCommandPath = resolve(value);
    else if (argument === '--run-key') runKey = value;
    else throw new Error(`Unknown argument: ${argument}`);
    index += 1;
  }
  return { configPath, telemetryCommandPath, runKey };
}

export function localDateKey(now = new Date(), timezone = DEFAULT_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const value = Object.fromEntries(parts.map(({ type, value: partValue }) => [type, partValue]));
  return `${value.year}${value.month}${value.day}`;
}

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
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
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

export async function runManagedMorning({
  configPath = DEFAULT_CONFIG,
  telemetryCommandPath,
  now = new Date(),
  runKey: requestedRunKey,
  manager = runMorningDryRun,
  reporter = reportManagedRun,
} = {}) {
  const startedAt = new Date(now).toISOString();
  const dateKey = localDateKey(new Date(now));
  const runKey = requestedRunKey ?? `morning-sales-${dateKey}`;
  if (typeof runKey !== 'string' || !RUN_KEY.test(runKey)) throw new Error('Invalid managed morning run key.');
  const evidenceRef = `sales-manager:morning:${dateKey}`;
  const reporterOptions = { telemetryCommandPath };
  const reportVerified = async (envelope) => {
    const acknowledgement = await reporter(envelope, reporterOptions);
    if (acknowledgement?.ok !== true || acknowledgement.run?.runKey !== runKey
        || acknowledgement.run?.capabilitySlug !== CAPABILITY_SLUG
        || acknowledgement.run?.status !== envelope.status) {
      throw new Error('Management telemetry did not acknowledge the requested run and status. A closed daily run requires an explicit recovery run key.');
    }
    return acknowledgement;
  };

  await reportVerified({ runKey, status: 'running', startedAt, reads: 0, errors: 0, evidenceRef });

  let result;
  try {
    result = await manager({ configPath, now: new Date(now) });
  } catch (error) {
    const finishedAt = new Date().toISOString();
    const failure = classifyMorningFailure(error);
    try {
      await reportVerified({
        runKey,
        status: 'failed',
        startedAt,
        finishedAt,
        reads: 0,
        errors: 1,
        evidenceRef: `sales-manager:morning-failed:${dateKey}:${failure.stage}:${failure.code}`,
      });
    } catch (telemetryError) {
      throw new AggregateError([error, telemetryError], 'AI Sales Manager and terminal telemetry both failed.');
    }
    throw error;
  }

  const finishedAt = new Date().toISOString();
  const terminal = await reportVerified({
    runKey,
    status: 'succeeded',
    startedAt,
    finishedAt,
    reads: 1,
    errors: 0,
    evidenceRef,
  });

  return {
    managementTelemetry: {
      capability: CAPABILITY_SLUG,
      runKey,
      status: terminal.run.status,
      runId: terminal.run.id,
      hostBoundByDpapi: true,
      externalWrites: 0,
      externalSends: 0,
    },
    result,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const output = await runManagedMorning(parseArgs(process.argv.slice(2)));
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
