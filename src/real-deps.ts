import { execFile, execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { dataDir, helperFiles, logPath, type Env, type HelperFiles } from './paths.ts';
import { findSessionName, readSessionFiles, sessionsDir } from './sessions.ts';
import type { GuardStart } from './gatekeeper.ts';
import { notifierScript, notifyPlan, notifySettings } from './guard.ts';
import { parseActivity, shouldClose } from './idle.ts';
import { answeredPeerMessages, childReported, type PeerMessage } from './transcript.ts';
import { encodeCommand, isCallerClaudeVar, PWSH_ARGS, type Command } from './tab.ts';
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

/** Reads "PID FILETIME" lines (child processes and their creation times); a line without a time has `created: null`. */
export function parseChildProcesses(text: string): { pid: number; created: string | null }[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const record = parsePidRecord(line);
    return record === null ? [] : [{ pid: record.pid, created: record.startTime }];
  });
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
 * A start time that cannot be read now (the PowerShell lookup failed) counts as the same process: a false "gone"
 * costs more (a false "closed" report, a child counted as done, an idle closer that stops) than a missed recycled
 * pid, which the next look catches (evaluation R2-N4).
 */
export function isSameProcess(record: PidRecord, check: ProcessCheck = REAL_PROCESS_CHECK): boolean {
  if (!check.alive(record.pid)) return false;
  if (record.startTime === null) return true;
  const now = check.startTimeOf(record.pid);
  return now === null || now === record.startTime;
}

/** The caller's Claude Code variables stop a new tab registering for messaging (multi-manager spike). */
export function launchEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !isCallerClaudeVar(key)));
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
    readPending: () => readOrNull(files.answerPending),
    quiet: (ms) => helperQuiet(files, ms, Date.now(), () => waitingOnHelpers(process.env)(basename(files.dir))),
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

export const LOG_ROTATE_BYTES = 1_048_576;

/** Above 1 MB the log moves to gatekeeper.log.1 (replacing the older one) and a new one starts (evaluation N14). */
export function appendLog(env: Env, entry: object): void {
  const path = logPath(env);
  mkdirSync(dirname(path), { recursive: true });
  try {
    if (statSync(path).size > LOG_ROTATE_BYTES) renameSync(path, `${path}.1`);
  } catch {
    // no log yet, or another process just rotated it
  }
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

/**
 * True when the helper is not busy and nothing has happened for `ms`: no Stop or typed prompt (activity.json), no
 * transcript write and no pending-reply write (evaluation B1). False when there is no activity record, or while a
 * helper it started is still working (`helpersWorking`, markers only), so an interim "waiting" reply is not handed
 * back early (evaluation B2).
 */
export function helperQuiet(files: HelperFiles, ms: number, now = Date.now(), helpersWorking: () => boolean = () => false): boolean {
  if (helpersWorking()) return false;
  const activity = parseActivity(readOrNull(files.activity));
  const writes = [lastWriteMs(activity?.transcript), lastWriteMs(files.answerPending)].filter((t): t is number => t !== null);
  return shouldClose(activity, now, writes.length > 0 ? Math.max(...writes) : null, ms);
}

/** The notifier is a fresh scripted session: none of the caller's Claude Code or visible-agents variables. */
export function notifierEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(launchEnv(env)).filter(([key]) => !key.startsWith('VA_')));
}

/**
 * True once the process in a "PID STARTTIME" file has ended. The cheap alive check runs every time; the start-time
 * check (a PowerShell run) at most once per `fullEveryMs`, which is when a recycled pid is caught.
 */
export function wrapperGoneCheck(path: string, check: ProcessCheck = REAL_PROCESS_CHECK, now = Date.now, fullEveryMs = 60_000): () => boolean {
  let lastFull = -Infinity;
  return () => {
    const record = readPidRecord(path);
    if (record === null || !check.alive(record.pid)) return true;
    if (now() - lastFull < fullEveryMs) return false;
    lastFull = now();
    return !isSameProcess(record, check);
  };
}

export interface NotifierOptions {
  helperDir: string;
  /** The helper's working folder; the helper folder is used if it is gone. */
  cwd: string;
  permissionMode: string | undefined;
  env: NodeJS.ProcessEnv;
}

/**
 * Sends a message to a named session with a one-shot `claude -p --model haiku` run (checked by the coordinator:
 * delivered in about 9 s). Rejects with the reason when the run fails.
 */
export function notifyWithClaude(options: NotifierOptions): (name: string, text: string) => Promise<boolean> {
  return (name, text) => {
    const plan = notifyPlan(name, text, options.helperDir);
    writeAtomic(plan.messageFile.path, plan.messageFile.content);
    const settings = join(options.helperDir, 'notify-settings.json');
    const promptFile = join(options.helperDir, 'notify-prompt.md');
    writeAtomic(settings, notifySettings(options.helperDir));
    writeAtomic(promptFile, plan.prompt);
    const script = notifierScript(promptFile, settings, options.permissionMode);
    const cwd = existsSync(options.cwd) ? options.cwd : options.helperDir;
    return new Promise((resolve, reject) => {
      execFile('pwsh', [...PWSH_ARGS, encodeCommand(script)], { cwd, env: notifierEnv(options.env), timeout: 180_000, windowsHide: true, encoding: 'utf8' }, (error, stdout, stderr) => {
        if (error === null) resolve(true);
        else reject(new Error(`${error.message.split('\n')[0]} ${`${stderr}${stdout}`.trim().slice(-300)}`.trim()));
      });
    });
  };
}

/** Starts the guard for one message-answer helper, detached so it outlives the hook (evaluation F2). */
export function startGuard(guard: GuardStart): void {
  const script = join(import.meta.dirname, '..', 'scripts', 'guard.ts');
  const child = spawn(process.execPath, [script, guard.id, guard.parentSessionId, guard.cwd, guard.permissionMode ?? '-'], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  // Recorded before the guard has even loaded, so a parent helper sees it is watching from the start (evaluation R2-N3).
  // The guard rewrites it with its start time.
  if (child.pid !== undefined) writeAtomic(helperFiles(process.env, guard.id).guardPid, String(child.pid));
}

/** Starts the idle closer for one helper, detached so it outlives the hook (proving test T1.9). */
export function startIdleWatcher(id: string): void {
  const script = join(import.meta.dirname, '..', 'scripts', 'idle-watcher.ts');
  spawn(process.execPath, [script, id], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

/**
 * True while the pid recorded in a "PID STARTTIME" file is alive. Only the cheap check: this runs for every child on
 * every Stop, and a PowerShell start-time run per child could overrun the Stop hook's time limit (evaluation R2-N4).
 */
function recordedProcessRunning(path: string, check: ProcessCheck): boolean {
  const record = readPidRecord(path);
  return record !== null && check.alive(record.pid);
}

/**
 * A child counts as pending until its answer has been delivered or it was reported closed (evaluation F3): an
 * answer.md alone is not enough, because the child sends its message in a later turn. A child whose tab is gone
 * still counts while its guard runs, since the guard will report it; with no guard left, it no longer counts.
 *
 * Given the parent's transcript (the catcher), a marked child also needs its message, or the guard's report, to
 * have been answered there: a message sent while the parent is busy is held until its turn ends, so the marker
 * alone would let the parent's interim reply count as its answer (evaluation B2). Marker times cannot decide this:
 * the child's PostToolUse hook writes `delivered` after the message has already entered an idle parent's
 * transcript. Without a readable transcript, the markers alone decide.
 */
export function waitingOnHelpers(env: Env, check: ProcessCheck = REAL_PROCESS_CHECK, readTranscript: (path: string) => string | null = readOrNull): (id: string, transcriptPath?: string) => boolean {
  return (id, transcriptPath) => {
    let children: string[];
    try {
      children = readdirSync(helperFiles(env, id).children);
    } catch {
      return false;
    }
    let answered: PeerMessage[] | null | undefined;
    const messages = () => {
      if (answered === undefined) {
        const jsonl = transcriptPath === undefined ? null : readTranscript(transcriptPath);
        answered = jsonl === null ? null : answeredPeerMessages(jsonl);
      }
      return answered;
    };
    return children.some((child) => {
      const files = helperFiles(env, child);
      if (existsSync(files.delivered) || existsSync(files.closed)) {
        const seen = messages();
        return seen !== null && !childReported(seen, child);
      }
      return recordedProcessRunning(files.wrapperPid, check) || recordedProcessRunning(files.guardPid, check);
    });
  };
}
