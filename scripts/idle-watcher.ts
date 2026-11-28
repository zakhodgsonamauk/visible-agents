// Closes a helper's tab after 10 minutes with no new prompt and no transcript write. Exits when the tab is gone.
// Detached; one per helper, started by the answer catcher after the first answer.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { parseActivity, runIdleWatcher } from '../src/idle.ts';
import { helperFiles } from '../src/paths.ts';
import { appendLog, isAlive, isSameProcess, lastWriteMs, readOrNull, readPidRecord, waitingOnHelpers } from '../src/real-deps.ts';

/** Process ids whose parent is `pid` (one PowerShell run, only at kill time). */
function childProcessIds(pid: number): number[] {
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter 'ParentProcessId=${pid}').ProcessId`], {
      encoding: 'utf8',
      windowsHide: true,
    });
    return out.split(/\s+/).map((text) => Number.parseInt(text, 10)).filter((n) => Number.isInteger(n) && n > 0);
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
    kill: () => {
      const r = record();
      if (r === null) return;
      // End what the tab's PowerShell started (claude and its children), not the PowerShell itself: it then records
      // the exit and ends with code 0, which closes the tab under any Terminal profile. Fall back to the whole tab.
      const children = childProcessIds(r.pid);
      const targets = children.length > 0 ? children : [r.pid];
      for (const pid of targets) {
        try {
          execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        } catch {
          // already gone
        }
      }
    },
  });
  try {
    appendLog(process.env, { decision: `idle-${end}`, why: 'idle watcher ended', helper: id });
  } catch {
    // nothing more we can do
  }
}
