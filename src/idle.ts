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
export interface IdleWatcherDeps {
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  /** exit.json exists: claude has ended and the tab is closing by itself. */
  exited: () => boolean;
  /** Cheap check that the tab's recorded pid is alive; false when none is recorded. */
  pidAlive: () => boolean;
  /** Full check that the live pid is still the tab's process (same start time); a PowerShell run, so only before a kill. */
  sameProcess: () => boolean;
  activity: () => Activity | null;
  lastWrite: (transcript: string | undefined) => number | null;
  /** True while a background helper this helper started is still working. */
  waitingOnHelpers: () => boolean;
  /** Ends the tab's process tree. */
  kill: () => void;
}

export type IdleWatcherEnd = 'gone' | 'closed' | 'recycled';

/** Closes a helper's tab once it has been quiet for 10 minutes; ends when the tab is gone. */
export async function runIdleWatcher(deps: IdleWatcherDeps, pollMs = 30_000): Promise<IdleWatcherEnd> {
  for (;;) {
    await deps.sleep(pollMs);
    if (deps.exited() || !deps.pidAlive()) return 'gone';
    const activity = deps.activity();
    if (!shouldClose(activity, deps.now(), deps.lastWrite(activity?.transcript))) continue;
    // A helper waiting on its own background helpers is not finished (evaluation N4).
    if (deps.waitingOnHelpers()) continue;
    // Never kill a tab that is closing by itself, or a different program that got the pid (evaluation F5).
    if (deps.exited()) return 'gone';
    if (!deps.sameProcess()) return 'recycled';
    deps.kill();
    return 'closed';
  }
}

export function shouldClose(activity: Activity | null, now: number, lastWrite: number | null = null, idleMs = IDLE_MS): boolean {
  if (activity === null || activity.busy) return false;
  return now - Math.max(activity.at, lastWrite ?? 0) >= idleMs;
}

/**
 * What the idle closer ends: the children of the tab's PowerShell that it started (claude and its children),
 * so the tab script records the exit and closes the tab itself. Windows keeps a dead parent's pid in
 * ParentProcessId, so a child created before the tab started belongs to an earlier owner of that pid and is left
 * alone (evaluation CQ1). With no start time, or no child left, only the tab process itself (already checked).
 */
export function idleKillTargets(tab: { pid: number; startTime: string | null }, children: { pid: number; created: string | null }[]): number[] {
  if (tab.startTime === null) return [tab.pid];
  const started = BigInt(tab.startTime);
  const own = children.filter((child) => child.created !== null && /^\d+$/.test(child.created) && BigInt(child.created) >= started).map((child) => child.pid);
  return own.length > 0 ? own : [tab.pid];
}

export interface IdleKillDeps {
  record: () => { pid: number; startTime: string | null } | null;
  /** Child processes of a pid, with their creation times (one PowerShell run). */
  children: (pid: number) => { pid: number; created: string | null }[];
  /** Full check that the recorded pid is still the tab's process. */
  sameProcess: (record: { pid: number; startTime: string | null }) => boolean;
  /** Ends a process tree. */
  taskkill: (pid: number) => void;
}

/** Ends an idle tab's own processes. Re-checks the tab process right before the kill; false when nothing was killed. */
export function killIdleTab(deps: IdleKillDeps): boolean {
  const record = deps.record();
  if (record === null) return false;
  const targets = idleKillTargets(record, deps.children(record.pid));
  if (!deps.sameProcess(record)) return false;
  for (const pid of targets) deps.taskkill(pid);
  return true;
}
