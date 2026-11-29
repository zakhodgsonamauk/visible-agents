import { join } from 'node:path';
import { parseAgentCall, type AgentCall } from './hook-input.ts';
import { helperId, windowName } from './naming.ts';
import { helperFiles, type Env, type HelperFiles } from './paths.ts';
import { answerReason, closedReason, fallbackWarning, startedReason, timeoutReason } from './reasons.ts';
import { checkScreen } from './screen.ts';
import { HELPER_RULE, helperSettings, promptText } from './setup.ts';
import { claudeArgs, tabCommand, wrapperScript, type Command } from './tab.ts';
import { DEFAULT_LIMITS, type StartOutcome, type WaitLimits, type WaitOutcome } from './wait.ts';
import { str } from './util.ts';

export type HookOutput =
  | { hookSpecificOutput: { hookEventName: 'PreToolUse'; permissionDecision: 'deny'; permissionDecisionReason: string } }
  | { systemMessage: string };

export interface LogEntry {
  decision: string;
  why: string;
  helper?: string;
}

export interface GatekeeperDeps {
  env: Env;
  platform: string;
  wtPath: string;
  random: () => string;
  /** Writes a file, creating its folder. */
  writeFile: (path: string, content: string) => void;
  openTab: (command: Command) => Promise<void>;
  waitFor: (files: HelperFiles, limits: WaitLimits) => Promise<WaitOutcome>;
  /** Waits only until the tab shows it started (background requests). */
  waitForStart: (files: HelperFiles, limits: WaitLimits) => Promise<StartOutcome>;
  log: (entry: LogEntry) => void;
  /** Absolute folder of this plugin's scripts. */
  scriptsDir: string;
  /** Set when the plugin was loaded with --plugin-dir, so helpers load it the same way. */
  pluginDir?: string;
  fileExists: (path: string) => boolean;
  /** A file's text, or null when it cannot be read. */
  readFile: (path: string) => string | null;
  /** Current messaging name of a running session, or null when it has none. */
  sessionName: (sessionId: string) => string | null;
  /** Installs the Terminal profile if missing; true only if it was already there (Terminal reads new profiles on restart). */
  profileReady: () => boolean;
  /** Best-effort removal of helper folders older than 7 days. */
  prune: () => void;
  /** Starts a detached guard that reports a message-answer helper that ends before delivering. */
  startGuard: (guard: GuardStart) => void;
  limits?: WaitLimits;
}

export interface GuardStart {
  id: string;
  /** Where the guard sends its report. */
  parentSessionId: string;
  /** The helper's working folder; the guard's notifier runs there too. */
  cwd: string;
  /** The starting session's permission mode, so the notifier's message is not held. */
  permissionMode: string | undefined;
}

/** For side jobs (logging, pruning) that must never change the outcome. */
function safe(action: () => void): void {
  try {
    action();
  } catch {
    // must never change the outcome
  }
}

function deny(reason: string): HookOutput {
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } };
}

/**
 * Gives up on a tab that has not started: one that starts after all exits at once instead of doing the task twice.
 * Returns false if it started after all: the tab checks `cancelled` before it writes its pid, so a pid seen after
 * `cancelled` was written means it got past that check and is running (evaluation N5).
 */
function cancelTab(files: HelperFiles, deps: GatekeeperDeps): boolean {
  safe(() => deps.writeFile(files.cancelled, ''));
  return !deps.fileExists(files.wrapperPid);
}

/**
 * For a running helper whose answer will come as a message:
 * - a helper that started it is not finished until it has delivered (end-to-end test). Recorded only once the
 *   child's tab is running, so a child that never ran is never waited on (evaluation F3);
 * - a guard reports it if it ends before delivering (evaluation F2).
 */
function watchMessageHelper(id: string, call: AgentCall, deps: GatekeeperDeps): void {
  const parentHelper = str(deps.env.VA_HELPER_ID);
  if (parentHelper !== undefined) safe(() => deps.writeFile(join(helperFiles(deps.env, parentHelper).children, id), ''));
  safe(() => deps.startGuard({ id, parentSessionId: call.sessionId, cwd: call.cwd, permissionMode: call.permissionMode }));
}

/** Helper folders are kept for 7 days; reusing one would hand back its old answer (evaluation F4). */
function freshHelperId(description: string, deps: GatekeeperDeps): string | null {
  for (let tries = 0; tries < 8; tries++) {
    const id = helperId(description, deps.random);
    if (!deps.fileExists(helperFiles(deps.env, id).dir)) return id;
  }
  return null;
}

async function launch(call: AgentCall, id: string, files: HelperFiles, deps: GatekeeperDeps): Promise<void> {
  const root = str(deps.env.VA_ROOT) ?? call.sessionId;
  deps.writeFile(files.settings, helperSettings({ id, root, parentSessionId: call.sessionId, scriptsDir: deps.scriptsDir, helperDir: files.dir }));
  deps.writeFile(files.task, call.prompt);
  deps.writeFile(files.prompt, promptText(call.prompt, files.task));
  deps.writeFile(files.rule, HELPER_RULE);
  if (call.background) deps.writeFile(files.deliver, '');
  const script = wrapperScript(id, call.cwd, files, claudeArgs(call, id, files, deps.pluginDir));
  await deps.openTab(tabCommand(deps.wtPath, windowName(root), id, call.cwd, script, deps.profileReady()));
}

/** Returns the hook's output, or null to let the hidden helper run as usual. */
export async function runGatekeeper(raw: string, deps: GatekeeperDeps): Promise<HookOutput | null> {
  const log = (entry: LogEntry) => safe(() => deps.log(entry));
  let call = parseAgentCall(raw);
  if (call === null) {
    log({ decision: 'step-aside', why: 'not a readable Agent call' });
    return null;
  }
  if (call.teamSpawn) {
    log({ decision: 'step-aside', why: 'agent-team teammate' });
    return null;
  }
  const screen = checkScreen(deps.env, deps.platform);
  if (!screen.screen) {
    log({ decision: 'step-aside', why: screen.why });
    return null;
  }

  // Forking needs the starting session's conversation record (proving test T1.8).
  if (call.subagentType === 'fork' && !deps.fileExists(call.transcriptPath)) call = { ...call, subagentType: undefined };
  // A message answer needs the starting session's messaging name (proving test T1.6); without one, wait instead.
  const messageable = deps.sessionName(call.sessionId) !== null;
  if (call.background && !messageable) {
    call = { ...call, background: false };
    log({ decision: 'background-as-waiting', why: 'starting session has no messaging name' });
  }
  safe(deps.prune);

  const id = freshHelperId(call.description, deps);
  if (id === null) {
    log({ decision: 'fallback', why: 'no unused helper name after 8 tries' });
    return { systemMessage: fallbackWarning('could not pick an unused helper name') };
  }
  const files = helperFiles(deps.env, id);
  try {
    await launch(call, id, files, deps);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    log({ decision: 'fallback', why, helper: id });
    return { systemMessage: fallbackWarning(why) };
  }

  const limits = deps.limits ?? DEFAULT_LIMITS;
  const notStarted = () => ({ systemMessage: fallbackWarning(`the tab did not start within ${Math.round(limits.startGraceMs / 1000)} seconds`) });

  // wt.exe returns before the tab runs anything, so a background helper is reported started only once its tab
  // shows it is running (evaluation F1). From then on, nothing may hand the task to the hidden helper as well.
  if (call.background) {
    let start: StartOutcome;
    try {
      start = await deps.waitForStart(files, limits);
    } catch {
      start = 'never-started';
    }
    if (start === 'never-started' && cancelTab(files, deps)) {
      log({ decision: 'never-started', why: 'background request', helper: id });
      return notStarted();
    }
    watchMessageHelper(id, call, deps);
    log({ decision: 'started-background', why: 'background request', helper: id });
    return deny(startedReason(id));
  }

  const waitOnce = async (): Promise<WaitOutcome> => {
    try {
      return await deps.waitFor(files, limits);
    } catch {
      return { kind: 'timeout' };
    }
  };
  let outcome = await waitOnce();
  if (outcome.kind === 'never-started' && !cancelTab(files, deps)) outcome = await waitOnce();
  log({ decision: `waited-${outcome.kind}`, why: 'waiting request', helper: id });
  switch (outcome.kind) {
    case 'answer':
      // A pending reply is saved as the answer, so a later Stop does not save another one (evaluation B1).
      if (outcome.pending === true) safe(() => deps.writeFile(files.answer, outcome.text));
      return deny(answerReason(id, outcome.text, outcome.pending === true));
    case 'closed':
      return deny(closedReason(id));
    case 'timeout': {
      safe(() => deps.writeFile(files.deliver, ''));
      // The catcher saves the answer before it looks for the deliver flag, so an answer saved just now is seen
      // here or by the catcher, possibly both (evaluation N1). Returned here, it must not be sent again as well.
      const late = deps.readFile(files.answer);
      if (late !== null) {
        safe(() => deps.writeFile(files.delivered, ''));
        return deny(answerReason(id, late));
      }
      watchMessageHelper(id, call, deps);
      return deny(timeoutReason(id, Math.round(limits.limitMs / 60_000), messageable));
    }
    case 'never-started':
      cancelTab(files, deps);
      return notStarted();
  }
}
