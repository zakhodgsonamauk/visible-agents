// PreToolUse hook on Agent: opens the helper as a visible tab (see src/gatekeeper.ts).
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { runGatekeeper } from '../src/gatekeeper.ts';
import { claudeDir, isInsideFolder } from '../src/paths.ts';
import { appendLog, openTab, profileReady, pruneHelpers, readOrNull, sessionNameOf, startGuard, waitForFiles, waitForStartFiles, writeFileMkdir } from '../src/real-deps.ts';
import { fallbackWarning } from '../src/reasons.ts';

const scriptsDir = import.meta.dirname;
const pluginRoot = join(scriptsDir, '..');
// Loaded with --plugin-dir rather than installed: helpers must load it the same way so nested helpers work.
const installed = isInsideFolder(pluginRoot, join(claudeDir(process.env), 'plugins'));

try {
  const output = await runGatekeeper(await text(process.stdin), {
    env: process.env,
    platform: process.platform,
    wtPath: 'wt.exe',
    random: () => randomBytes(3).toString('hex'),
    writeFile: writeFileMkdir,
    openTab,
    waitFor: waitForFiles,
    waitForStart: waitForStartFiles,
    log: (entry) => appendLog(process.env, entry),
    scriptsDir,
    ...(installed ? {} : { pluginDir: pluginRoot }),
    fileExists: existsSync,
    readFile: readOrNull,
    sessionName: sessionNameOf(process.env),
    profileReady: () => profileReady(),
    prune: () => pruneHelpers(process.env),
    startGuard,
  });
  if (output !== null) process.stdout.write(JSON.stringify(output));
} catch (error) {
  // Never leave the session stuck: the hidden helper runs as usual, with a one-line warning (plan review N4).
  const why = error instanceof Error ? error.message : String(error);
  try {
    appendLog(process.env, { decision: 'error', why: error instanceof Error ? error.stack ?? why : why });
  } catch {
    // nothing more we can do
  }
  process.stdout.write(JSON.stringify({ systemMessage: fallbackWarning(`visible-agents failed: ${why}`) }));
}
