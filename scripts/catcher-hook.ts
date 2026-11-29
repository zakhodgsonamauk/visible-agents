// Stop hook, set in each helper's own settings file. Does nothing unless this session is a visible helper (VA_HELPER_ID set).
import { existsSync, rmSync } from 'node:fs';
import { text } from 'node:stream/consumers';
import { runCatcher, type StopInput } from '../src/catcher.ts';
import { appendLog, readOrNull, sessionNameOf, startIdleWatcher, waitingOnHelpers, writeAtomic } from '../src/real-deps.ts';
import { lastAssistantTextFrom } from '../src/transcript.ts';
import { isRecord } from '../src/util.ts';

// Screenless runs inside a helper inherit VA_HELPER_ID; only the helper's own interactive session counts (N11).
if (process.env.VA_HELPER_ID && process.env.CLAUDE_CODE_ENTRYPOINT === 'cli') {
  try {
    const data: unknown = JSON.parse(await text(process.stdin));
    const input: StopInput = isRecord(data) ? data : {};
    const output = runCatcher(input, process.env, {
      exists: existsSync,
      writeAtomic,
      remove: (path) => { rmSync(path, { force: true }); },
      lastAssistantText: (path) => {
        const jsonl = readOrNull(path);
        return jsonl === null ? null : lastAssistantTextFrom(jsonl);
      },
      startIdleWatcher,
      sessionName: sessionNameOf(process.env),
      waitingOnHelpers: waitingOnHelpers(process.env),
      now: Date.now,
      log: (entry) => appendLog(process.env, entry),
    });
    if (output !== null) process.stdout.write(JSON.stringify(output));
  } catch (error) {
    // Logged, and shown in the helper's tab as a hook error; it never blocks the helper.
    const why = error instanceof Error ? error.stack ?? error.message : String(error);
    try {
      appendLog(process.env, { decision: 'catcher-error', why, helper: process.env.VA_HELPER_ID });
    } catch {
      // nothing more we can do
    }
    process.stderr.write(`visible-agents: could not save this helper's answer: ${why}\n`);
    process.exitCode = 1;
  }
}
