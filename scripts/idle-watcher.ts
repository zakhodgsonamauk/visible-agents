// Closes a helper's tab after 10 minutes with no new prompt and no transcript write. Exits when the tab is gone.
// Detached; one per helper, started by the answer catcher after the first answer.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { killIdleTab, parseActivity, runIdleWatcher } from '../src/idle.ts';
import { helperFiles } from '../src/paths.ts';
import { appendLog, isAlive, isSameProcess, lastWriteMs, parseChildProcesses, readOrNull, readPidRecord, waitingOnHelpers } from '../src/real-deps.ts';

/** Processes whose parent is `pid`, with their creation times as Windows file times (one PowerShell run, only at kill time). */
function childProcesses(pid: number): { pid: number; created: string | null }[] {
  try {
    const out = execFileSync('powershell', [
      '-NoProfile', '-NonInteractive', '-Command',
      `Get-CimInstance Win32_Process -Filter 'ParentProcessId=${pid}' | ForEach-Object { "$($_.ProcessId) $(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() })" }`,
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 15_000 });
    return parseChildProcesses(out);
  } catch {
    return [];
  }
}

const id = process.argv[2];
if (id !== undefined && id !== '') {
  const files = helperFiles(process.env, id);
  const record = () => readPidRecord(files.wrapperPid);
  const pending = waitingOnHelpers(process.env);
  const end = await runIdleWatcher({
    sleep: async (ms) => { await delay(ms); },
    now: Date.now,
    exited: () => existsSync(files.exit),
    pidAlive: () => {
      const r = record();
      return r !== null && isAlive(r.pid);
    },
    sameProcess: () => {
      const r = record();
      return r !== null && isSameProcess(r);
    },
    activity: () => parseActivity(readOrNull(files.activity)),
    lastWrite: lastWriteMs,
    waitingOnHelpers: () => pending(id),
    // Ends what the tab's PowerShell started (claude and its children), not the PowerShell itself: it then records
    // the exit and ends with code 0, which closes the tab under any Terminal profile (evaluation CQ1 for the filter).
    kill: () => {
      killIdleTab({
        record,
        children: childProcesses,
        sameProcess: (r) => isSameProcess(r),
        taskkill: (pid) => {
          try {
            execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
          } catch {
            // already gone
          }
        },
      });
    },
  });
  try {
    appendLog(process.env, { decision: `idle-${end}`, why: 'idle watcher ended', helper: id });
  } catch {
    // nothing more we can do
  }
}
