// PostToolUse hook on SendMessage, set in each helper's own settings file. Does nothing unless this session is a
// visible helper that was asked to send its answer.
import { existsSync } from 'node:fs';
import { recordDelivery } from '../src/catcher.ts';
import { writeAtomic } from '../src/real-deps.ts';

if (process.env.VA_HELPER_ID) {
  try {
    recordDelivery(process.env, { exists: existsSync, writeAtomic });
  } catch {
    // Without the marker the guard still delivers the answer when the tab closes.
  }
}
