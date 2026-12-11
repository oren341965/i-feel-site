#!/usr/bin/env node

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMorningDryRun } from './morning-run.mjs';
import { classifyMorningFailure } from './morning-failure.mjs';
import { reportManagedRun } from './managed-telemetry.mjs';
import { captureMorningTaskProof } from './morning-task-proof.mjs';

// Retain the public helper exports without making worker readers depend on this CLI.
export { defaultTelemetryCommandPath, runPowerShell, readManagedJournal, reportManagedRun }
  from './managed-telemetry.mjs';

const CAPABILITY_SLUG = 'ai-sales-manager';
const DEFAULT_CONFIG = fileURLToPath(new URL('../runtime/config.example.json', import.meta.url));
const DEFAULT_TIMEZONE = 'Asia/Jerusalem';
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

export async function runManagedMorning({
  configPath = DEFAULT_CONFIG,
  telemetryCommandPath,
  now = new Date(),
  runKey: requestedRunKey,
  manager = runMorningDryRun,
  reporter = reportManagedRun,
  wakeCollector,
} = {}) {
  const startedAt = new Date(now).toISOString();
  const dateKey = localDateKey(new Date(now));
  const runKey = requestedRunKey ?? `morning-sales-${dateKey}`;
  if (typeof runKey !== 'string' || !RUN_KEY.test(runKey)) throw new Error('Invalid managed morning run key.');
  const wakeProof = wakeCollector ? await wakeCollector({configPath,runKey,now:new Date()}) : null;
  const evidenceRef = `sales-manager:morning:${dateKey}` + (wakeProof?.verified === true ? `:wake-sha256:${wakeProof.sha256}` : '');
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
      scheduledWakeProof: wakeProof,
      externalWrites: 0,
      externalSends: 0,
    },
    result,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const output = await runManagedMorning({...parseArgs(process.argv.slice(2)),wakeCollector:captureMorningTaskProof});
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
