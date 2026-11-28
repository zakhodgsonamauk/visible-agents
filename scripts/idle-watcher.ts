// Closes a helper's tab after 10 minutes with no new prompt and no transcript write. Exits when the tab is gone.
// Detached; one per helper, started by the answer catcher after the first answer.
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { parseActivity, shouldClose } from '../src/idle.ts';
import { helperFiles } from '../src/paths.ts';
import { isAlive, lastWriteMs, readOrNull, readPid } from '../src/real-deps.ts';

const id = process.argv[2];
if (id !== undefined && id !== '') {
  const files = helperFiles(process.env, id);
  for (;;) {
    await delay(30_000);
    const pid = readPid(files.wrapperPid);
    if (pid === null || !isAlive(pid)) break;
    const activity = parseActivity(readOrNull(files.activity));
    if (shouldClose(activity, Date.now(), lastWriteMs(activity?.transcript))) {
      // Ending the tab's PowerShell ends claude with it; the profile closes the tab on exit.
      try {
        execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } catch {
        // already gone
      }
      break;
    }
  }
}
