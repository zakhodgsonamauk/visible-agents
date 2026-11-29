import { homedir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';

export type Env = Record<string, string | undefined>;

/** Where visible-agents keeps its files: %LOCALAPPDATA%\visible-agents. */
export function dataDir(env: Env): string {
  return join(env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'visible-agents');
}

/** One JSON line per gatekeeper decision. */
export function logPath(env: Env): string {
  return join(dataDir(env), 'gatekeeper.log');
}

/** Claude Code's own folder: CLAUDE_CONFIG_DIR, else ~/.claude. */
export function claudeDir(env: Env): string {
  return env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
}

/** True if `path` is `folder` or inside it. */
export function isInsideFolder(path: string, folder: string): boolean {
  const rel = relative(folder, path);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export interface HelperFiles {
  dir: string;
  /** Extra settings passed to the helper's claude with --settings. */
  settings: string;
  /** The full task, always written; the prompt points here when the task is too long for a command line. */
  task: string;
  /** What the tab script passes to claude: the task itself, or a pointer to task.md. */
  prompt: string;
  /** The helper rule, passed with --append-system-prompt-file. */
  rule: string;
  /** Written by the tab script: its own process id. */
  wrapperPid: string;
  /** Written by the tab script when claude ends. */
  exit: string;
  /** Written by the answer catcher: the helper's first finished reply. */
  answer: string;
  /** Written by the answer catcher: a reply given while background jobs still ran; promoted after a quiet period. */
  answerPending: string;
  /** Written by the helper's hooks: busy or idle, and since when. */
  activity: string;
  /** Present when the answer must be sent as a message (background request, or the wait limit passed). */
  deliver: string;
  /** Present when the gatekeeper gave up on this tab; a late-starting tab script then exits at once. */
  cancelled: string;
  /** One empty file per background helper this helper started; its answer waits until they have answered. */
  children: string;
  /** Written by the catcher when it asks the helper to send its answer as a message. */
  deliveryAsked: string;
  /**
   * Written once a message answer has gone out: by the PostToolUse hook on a SendMessage to the starting session
   * after delivery was asked (scripts/delivered-hook.ts), by the waiting gatekeeper when it returned the answer
   * itself at its time limit, or by the guard.
   */
  delivered: string;
  /** Written by the guard when a message helper ended without an answer. */
  closed: string;
  /** Written by the guard: its own "PID STARTTIME", so others can tell whether it is still watching. */
  guardPid: string;
}

export function helperFiles(env: Env, id: string): HelperFiles {
  const dir = join(dataDir(env), 'helpers', id);
  return {
    dir,
    settings: join(dir, 'settings.json'),
    task: join(dir, 'task.md'),
    prompt: join(dir, 'prompt.md'),
    rule: join(dir, 'rule.md'),
    wrapperPid: join(dir, 'wrapper.pid'),
    exit: join(dir, 'exit.json'),
    answer: join(dir, 'answer.md'),
    answerPending: join(dir, 'answer-pending.md'),
    activity: join(dir, 'activity.json'),
    deliver: join(dir, 'deliver-by-message'),
    cancelled: join(dir, 'cancelled'),
    children: join(dir, 'children'),
    deliveryAsked: join(dir, 'delivery-asked'),
    delivered: join(dir, 'delivered'),
    closed: join(dir, 'closed'),
    guardPid: join(dir, 'guard.pid'),
  };
}
