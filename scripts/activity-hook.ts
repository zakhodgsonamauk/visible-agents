// UserPromptSubmit hook, set in each helper's own settings file. Does nothing unless this session is a visible helper.
import { recordActivity } from '../src/catcher.ts';
import { writeAtomic } from '../src/real-deps.ts';

if (process.env.VA_HELPER_ID) {
  try {
    recordActivity(process.env, { writeAtomic, now: Date.now });
  } catch {
    // Never stop a typed prompt; the idle closer only closes finished, quiet tabs anyway.
  }
}
