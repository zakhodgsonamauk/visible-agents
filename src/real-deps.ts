import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { dataDir, helperFiles, logPath, type Env, type HelperFiles } from './paths.ts';
import { findSessionName, readSessionFiles, sessionsDir } from './sessions.ts';
import type { Command } from './tab.ts';
import { ensureTerminalProfile } from './terminal-profile.ts';
import { waitForHelper, waitForStart, type StartOutcome, type WaitDeps, type WaitLimits, type WaitOutcome } from './wait.ts';

export function writeFileMkdir(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

/** Write then rename, so a reader never sees half a file. */
export function writeAtomic(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, content);
  renameSync(tmp, path);
}

export function readOrNull(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

/** A recorded process: its pid and, when known, its start time (Windows file time, kept as text: too big for a number). */
export interface PidRecord {
  pid: number;
  startTime: string | null;
}

/** Reads "PID" or "PID STARTTIME". */
export function parsePidRecord(text: string | null): PidRecord | null {
  if (text === null) return null;
  const [first, second] = text.trim().split(/\s+/);
  if (first === undefined || !/^\d+$/.test(first)) return null;
  const pid = Number.parseInt(first, 10);
  if (pid <= 0) return null;
  return { pid, startTime: second !== undefined && /^\d+$/.test(second) ? second : null };
}

export function readPidRecord(path: string): PidRecord | null {
  return parsePidRecord(readOrNull(path));
}

export function readPid(path: string): number | null {
  return readPidRecord(path)?.pid ?? null;
}

/** Cheap check that some process has this pid. Windows reuses pids, so it can be a different process. */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Start time of a running process as a Windows file time, or null when there is none. Costs a PowerShell run (about 1 s). */
export function processStartTime(pid: number): string | null {
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToFileTimeUtc()`], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 15_000,
    });
    const time = out.trim();
    return /^\d+$/.test(time) ? time : null;
  } catch {
    return null;
  }
}

export interface ProcessCheck {
  alive: (pid: number) => boolean;
  startTimeOf: (pid: number) => string | null;
}

export const REAL_PROCESS_CHECK: ProcessCheck = { alive: isAlive, startTimeOf: processStartTime };

/**
 * True only while the recorded process is still running: the pid is alive and, when a start time was recorded,
 * the live process started then. A pid reused by another program has a different start time (evaluation F5).
 */
export function isSameProcess(record: PidRecord, check: ProcessCheck = REAL_PROCESS_CHECK): boolean {
  if (!check.alive(record.pid)) return false;
  if (record.startTime === null) return true;
  return check.startTimeOf(record.pid) === record.startTime;
}

/** The caller's Claude Code variables stop a new tab registering for messaging (multi-manager spike). */
export function launchEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => !/^(CLAUDECODE$|CLAUDE_CODE_|CLAUDE_PID$)/.test(key) || key === 'CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS'),
  );
}

/**
 * Installs the Terminal profile if missing. True only if it was already there: a running Terminal reads new
 * profiles on restart, so a just-installed one cannot be named yet (plan review N8). Never throws (N5).
 */
export function profileReady(env: Env = process.env): boolean {
  try {
    return !ensureTerminalProfile(env).written;
  } catch {
    return false;
  }
}

export function openTab(command: Command): Promise<void> {
  return new Promise((resolve, reject) => {
    // No windowsHide: on wt.exe it hides the new Terminal window too.
    const child = spawn(command.file, command.args, { detached: true, stdio: 'ignore', env: launchEnv(process.env) });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

/** The 500 ms wait loops keep the cheap alive check; a recycled pid within one wait is not a real risk. */
function waitDeps(files: HelperFiles): WaitDeps {
  return {
    readAnswer: () => readOrNull(files.answer),
    hasExited: () => existsSync(files.exit),
    wrapperAlive: () => {
      const pid = readPid(files.wrapperPid);
      return pid === null ? null : isAlive(pid);
    },
    now: Date.now,
    sleep: async (ms) => { await delay(ms); },
  };
}

export function waitForFiles(files: HelperFiles, limits: WaitLimits): Promise<WaitOutcome> {
  return waitForHelper(waitDeps(files), limits);
}

export function waitForStartFiles(files: HelperFiles, limits: WaitLimits): Promise<StartOutcome> {
  return waitForStart(waitDeps(files), limits);
}

export function appendLog(env: Env, entry: object): void {
  const path = logPath(env);
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
}

/** Best-effort removal of helper folders not touched for `maxAgeMs` (plan review N15). */
export function pruneHelpers(env: Env, now = Date.now(), maxAgeMs = 7 * 24 * 60 * 60_000): void {
  const dir = join(dataDir(env), 'helpers');
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    const path = join(dir, name);
    try {
      if (now - statSync(path).mtimeMs > maxAgeMs) rmSync(path, { recursive: true, force: true });
    } catch {
      // in use or already gone
    }
  }
}

export function sessionNameOf(env: Env): (sessionId: string) => string | null {
  return (sessionId) => findSessionName(readSessionFiles(sessionsDir(env)), sessionId);
}

/** Last-modified time of a file in ms, or null when there is no such file. */
export function lastWriteMs(path: string | undefined): number | null {
  if (path === undefined) return null;
  try {
    return statSync(path).mtimeMs;
  } catch {
    return null;
  }
}

/** Starts the idle closer for one helper, detached so it outlives the hook (proving test T1.9). */
export function startIdleWatcher(id: string): void {
  const script = join(import.meta.dirname, '..', 'scripts', 'idle-watcher.ts');
  spawn(process.execPath, [script, id], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

/** True while the process recorded in a "PID STARTTIME" file is still running. */
function recordedProcessRunning(path: string, check: ProcessCheck): boolean {
  const record = readPidRecord(path);
  return record !== null && isSameProcess(record, check);
}

/**
 * A child counts as pending until its answer has been delivered or it was reported closed (evaluation F3): an
 * answer.md alone is not enough, because the child sends its message in a later turn. A child whose tab is gone
 * still counts while its guard runs, since the guard will report it; with no guard left, it no longer counts.
 */
export function waitingOnHelpers(env: Env, check: ProcessCheck = REAL_PROCESS_CHECK): (id: string) => boolean {
  return (id) => {
    let children: string[];
    try {
      children = readdirSync(helperFiles(env, id).children);
    } catch {
      return false;
    }
    return children.some((child) => {
      const files = helperFiles(env, child);
      if (existsSync(files.delivered) || existsSync(files.closed)) return false;
      return recordedProcessRunning(files.wrapperPid, check) || recordedProcessRunning(files.guardPid, check);
    });
  };
}
