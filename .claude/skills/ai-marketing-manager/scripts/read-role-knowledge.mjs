import { lstat, open } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAgentKnowledge } from './agent-knowledge.mjs';

const unavailable = status => ({ status, content: null, automaticConsumptionProven: false });

/** Read reference data only. Never write config, evidence, receipts or business data. */
export async function readRoleKnowledge({ configPath, role }) {
  if (!isAbsolute(configPath ?? '') || !/^[A-Z][A-Z0-9-]{1,39}$/u.test(role ?? '')) {
    return unavailable('KNOWLEDGE_CONFIG_INVALID');
  }
  let handle;
  try {
    const limit = 256 * 1024;
    const meta = await lstat(configPath);
    if (!meta.isFile() || meta.isSymbolicLink() || meta.size > limit) throw new Error('config');
    handle = await open(configPath, 'r');
    if (!(await handle.stat()).isFile()) throw new Error('config');
    const bytes = Buffer.alloc(limit + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = await handle.read(bytes, length, bytes.length - length, null);
      if (!read.bytesRead) break;
      length += read.bytesRead;
    }
    if (length > limit) throw new Error('config');
    const privateConfig = JSON.parse(bytes.subarray(0, length).toString('utf8').replace(/^\uFEFF/u, ''));
    // Pass only the two reference-reader fields; never return the private config.
    return await readAgentKnowledge({
      config: { VAULT_ROOT: privateConfig?.VAULT_ROOT, agentKnowledge: privateConfig?.agentKnowledge },
      route: role,
    });
  } catch {
    // Filesystem and parser errors may contain private paths or config values.
    return unavailable('KNOWLEDGE_CONFIG_UNAVAILABLE');
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

export async function roleKnowledgeCli(args) {
  const values = {};
  if (args.length !== 4) return { code: 2, result: unavailable('KNOWLEDGE_ARGUMENTS_INVALID') };
  for (let i = 0; i < args.length; i += 2) {
    if (!['--config', '--role'].includes(args[i]) || values[args[i]] !== undefined || !args[i + 1]) {
      return { code: 2, result: unavailable('KNOWLEDGE_ARGUMENTS_INVALID') };
    }
    values[args[i]] = args[i + 1];
  }
  if (!values['--config'] || !values['--role']) return { code: 2, result: unavailable('KNOWLEDGE_ARGUMENTS_INVALID') };
  return { code: 0, result: await readRoleKnowledge({ configPath: values['--config'], role: values['--role'] }) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { code, result } = await roleKnowledgeCli(process.argv.slice(2));
  process.stdout.write(JSON.stringify(result) + '\n');
  process.exitCode = code;
}
