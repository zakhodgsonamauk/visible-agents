// PostToolUse hook on SendMessage, set in each helper's own settings file. Does nothing unless this session is a
// visible helper that was asked to send its answer; then a send to the starting session marks it delivered.
import { existsSync } from 'node:fs';
import { text } from 'node:stream/consumers';
import { recordDelivery } from '../src/catcher.ts';
import { sessionNameOf, writeAtomic } from '../src/real-deps.ts';

if (process.env.VA_HELPER_ID) {
  try {
    let input: unknown;
    try {
      input = JSON.parse(await text(process.stdin));
    } catch {
      input = undefined;
    }
    recordDelivery(process.env, { exists: existsSync, writeAtomic, sessionName: sessionNameOf(process.env) }, input);
  } catch {
    // Without the marker the guard still delivers the answer when the tab closes.
  }
}
