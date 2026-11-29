// Watches one message-answer helper until its answer is delivered. If the helper ends first, tells the starting
// session: either its answer, or that it closed without one (evaluation F2). Detached; started by the gatekeeper.
// Arguments: helper id, starting session id, the helper's working folder, permission mode ("-" for none).
import { existsSync, rmSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { recordGuardPid, runGuard } from '../src/guard.ts';
import { helperFiles } from '../src/paths.ts';
import { appendLog, helperQuiet, notifyWithClaude, processStartTime, readOrNull, sessionNameOf, waitingOnHelpers, wrapperGoneCheck, writeAtomic } from '../src/real-deps.ts';

const [id, parentSessionId, cwd, mode] = process.argv.slice(2);

function log(entry: { decision: string; why: string }): void {
  try {
    appendLog(process.env, { ...entry, helper: id });
  } catch {
    // nothing more we can do
  }
}

if (id !== undefined && id !== '' && parentSessionId !== undefined && parentSessionId !== '' && cwd !== undefined) {
  const files = helperFiles(process.env, id);
  try {
    // Lets a parent helper tell whether this guard is still watching (src/real-deps.ts waitingOnHelpers).
    recordGuardPid(process.pid, processStartTime, (content) => writeAtomic(files.guardPid, content));
    log({ decision: 'guard-started', why: `reports to session ${parentSessionId}` });
    const sessionName = sessionNameOf(process.env);
    await runGuard(id, files, {
      exists: existsSync,
      readFile: readOrNull,
      writeFile: writeAtomic,
      wrapperGone: wrapperGoneCheck(files.wrapperPid),
      quiet: (ms) => helperQuiet(files, ms, Date.now(), () => waitingOnHelpers(process.env)(id)),
      parentName: () => sessionName(parentSessionId),
      notify: notifyWithClaude({ helperDir: files.dir, cwd, permissionMode: mode === undefined || mode === '-' ? undefined : mode, env: process.env }),
      log,
      sleep: async (ms) => { await delay(ms); },
    });
  } catch (error) {
    log({ decision: 'guard-error', why: error instanceof Error ? error.stack ?? error.message : String(error) });
  } finally {
    rmSync(files.guardPid, { force: true });
  }
}
