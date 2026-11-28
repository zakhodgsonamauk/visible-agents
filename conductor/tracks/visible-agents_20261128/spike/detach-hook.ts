// Throwaway T1.9: from a hook, start a detached process that writes a file after 60 s; title test for T1.7.
import { spawn } from 'node:child_process';
import { openSync, writeSync, closeSync } from 'node:fs';
import { text } from 'node:stream/consumers';
const input = JSON.parse(await text(process.stdin));
if (process.env.SPIKE_MODE === 'detach' && input.hook_event_name === 'Stop') {
  spawn(process.execPath, ['-e', "setTimeout(()=>require('fs').writeFileSync('C:/dev/va-scratch/alive.txt','yes '+new Date().toISOString()),60000)"], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}
if (process.env.SPIKE_MODE === 'title') {
  const fd = openSync('\\.\CONOUT$', 'w');
  writeSync(fd, `\x1b]0;NEEDS YOU - ${input.hook_event_name}\x07`);
  closeSync(fd);
}
