import { isRecord } from './util.ts';

export interface Activity {
  busy: boolean;
  at: number;
  /** The helper's transcript; its last-write time counts as activity too (plan review N1). */
  transcript?: string;
}

export const IDLE_MS = 10 * 60_000;

export function parseActivity(text: string | null): Activity | null {
  if (text === null) return null;
  try {
    const data: unknown = JSON.parse(text);
    if (isRecord(data) && typeof data.busy === 'boolean' && typeof data.at === 'number') {
      const activity: Activity = { busy: data.busy, at: data.at };
      if (typeof data.transcript === 'string') activity.transcript = data.transcript;
      return activity;
    }
  } catch {
    // fall through
  }
  return null;
}

/**
 * Close only a finished helper that has seen no prompt and no transcript write for `idleMs`. A follow-up that
 * arrives as a message may not fire UserPromptSubmit, but it does write to the transcript.
 */
export function shouldClose(activity: Activity | null, now: number, lastWrite: number | null = null, idleMs = IDLE_MS): boolean {
  if (activity === null || activity.busy) return false;
  return now - Math.max(activity.at, lastWrite ?? 0) >= idleMs;
}
