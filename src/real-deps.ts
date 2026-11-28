import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { dataDir, helperFiles, logPath, type Env, type HelperFiles } from './paths.ts';
import { findSessionName, readSessionFiles, sessionsDir } from './sessions.ts';
import type { Command } from './tab.ts';
import { ensureTerminalProfile } from './terminal-profile.ts';
import { waitForHelper, type WaitLimits, type WaitOutcome } from './wait.ts';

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

export function readPid(path: string): number | null {
  const text = readOrNull(path);
  const pid = text === null ? Number.NaN : Number.parseInt(text.trim(), 10);
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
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

export function waitForFiles(files: HelperFiles, limits: WaitLimits): Promise<WaitOutcome> {
  return waitForHelper({
    readAnswer: () => readOrNull(files.answer),
    hasExited: () => existsSync(files.exit),
    wrapperAlive: () => {
      const pid = readPid(files.wrapperPid);
      return pid === null ? null : isAlive(pid);
    },
    now: Date.now,
    sleep: async (ms) => { await delay(ms); },
  }, limits);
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

/** A child counts while its tab is alive without an answer, or for its first minute before the tab records its pid. */
export function waitingOnHelpers(env: Env, now = Date.now): (id: string) => boolean {
  return (id) => {
    let children: string[];
    try {
      children = readdirSync(helperFiles(env, id).children);
    } catch {
      return false;
    }
    return children.some((child) => {
      const files = helperFiles(env, child);
      if (existsSync(files.answer) || existsSync(files.exit)) return false;
      const pid = readPid(files.wrapperPid);
      if (pid !== null) return isAlive(pid);
      try {
        return now() - statSync(files.dir).mtimeMs < 60_000;
      } catch {
        return false;
      }
    });
  };
}
