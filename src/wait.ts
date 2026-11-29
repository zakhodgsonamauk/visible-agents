import { PENDING_QUIET_MS } from './pending.ts';

export type WaitOutcome =
  /** `pending`: a reply given while a background job still ran, handed back after a quiet period (evaluation B1). */
  | { kind: 'answer'; text: string; pending?: true }
  | { kind: 'closed' }
  | { kind: 'never-started' }
  | { kind: 'timeout' };

export interface WaitDeps {
  readAnswer: () => string | null;
  /** A reply given while background jobs still ran (answer-pending.md), or null. */
  readPending: () => string | null;
  /** True when the helper has shown no activity for `ms`. */
  quiet: (ms: number) => boolean;
  hasExited: () => boolean;
  /** null while the tab has not yet recorded its process id. */
  wrapperAlive: () => boolean | null;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

export interface WaitLimits {
  limitMs: number;
  startGraceMs: number;
  pollMs: number;
}

/** limitMs assumes the 3700 s hook time limit holds (time-limit proving run pending; plan review fix 3). */
export const DEFAULT_LIMITS: WaitLimits = { limitMs: 60 * 60_000, startGraceMs: 30_000, pollMs: 500 };

export type StartOutcome = 'started' | 'never-started';

/** Waits only until the tab shows it started (it recorded its pid, or claude already exited); the background path. */
export async function waitForStart(deps: Pick<WaitDeps, 'hasExited' | 'wrapperAlive' | 'now' | 'sleep'>, limits: WaitLimits = DEFAULT_LIMITS): Promise<StartOutcome> {
  const start = deps.now();
  for (;;) {
    if (deps.wrapperAlive() !== null || deps.hasExited()) return 'started';
    if (deps.now() - start >= limits.startGraceMs) return 'never-started';
    await deps.sleep(limits.pollMs);
  }
}

export async function waitForHelper(deps: WaitDeps, limits: WaitLimits = DEFAULT_LIMITS): Promise<WaitOutcome> {
  const start = deps.now();
  for (;;) {
    const answer = deps.readAnswer();
    if (answer !== null) return { kind: 'answer', text: answer };
    const pending = deps.readPending();
    const exited = deps.hasExited();
    const alive = exited ? false : deps.wrapperAlive();
    if (pending !== null && (alive === false || deps.quiet(PENDING_QUIET_MS))) return { kind: 'answer', text: pending, pending: true };
    if (alive === false) return { kind: 'closed' };
    const elapsed = deps.now() - start;
    if (alive === null && elapsed >= limits.startGraceMs) return { kind: 'never-started' };
    if (elapsed >= limits.limitMs) return { kind: 'timeout' };
    await deps.sleep(limits.pollMs);
  }
}
