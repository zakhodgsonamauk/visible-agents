import { join } from 'node:path';
import { parseAgentCall, type AgentCall } from './hook-input.ts';
import { helperId, windowName } from './naming.ts';
import { helperFiles, type Env, type HelperFiles } from './paths.ts';
import { answerReason, closedReason, fallbackWarning, startedReason, timeoutReason } from './reasons.ts';
import { checkScreen } from './screen.ts';
import { HELPER_RULE, helperSettings, promptText } from './setup.ts';
import { claudeArgs, tabCommand, wrapperScript, type Command } from './tab.ts';
import { DEFAULT_LIMITS, type WaitLimits, type WaitOutcome } from './wait.ts';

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
  log: (entry: LogEntry) => void;
  /** Absolute folder of this plugin's scripts. */
  scriptsDir: string;
  /** Set when the plugin was loaded with --plugin-dir, so helpers load it the same way. */
  pluginDir?: string;
  fileExists: (path: string) => boolean;
  /** Current messaging name of a running session, or null when it has none. */
  sessionName: (sessionId: string) => string | null;
  /** Installs the Terminal profile if missing; true only if it was already there (Terminal reads new profiles on restart). */
  profileReady: () => boolean;
  /** Best-effort removal of helper folders older than 7 days. */
  prune: () => void;
  limits?: WaitLimits;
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

/** Helper folders are kept for 7 days; reusing one would hand back its old answer (evaluation F4). */
function freshHelperId(description: string, deps: GatekeeperDeps): string | null {
  for (let tries = 0; tries < 8; tries++) {
    const id = helperId(description, deps.random);
    if (!deps.fileExists(helperFiles(deps.env, id).dir)) return id;
  }
  return null;
}

async function launch(call: AgentCall, id: string, files: HelperFiles, deps: GatekeeperDeps): Promise<void> {
  const root = deps.env.VA_ROOT ?? call.sessionId;
  deps.writeFile(files.settings, helperSettings({ id, root, parentSessionId: call.sessionId, scriptsDir: deps.scriptsDir, helperDir: files.dir }));
  deps.writeFile(files.task, call.prompt);
  deps.writeFile(files.prompt, promptText(call.prompt, files.task));
  deps.writeFile(files.rule, HELPER_RULE);
  if (call.background) deps.writeFile(files.deliver, '');
  // A helper that starts background helpers of its own is not finished until they answer (end-to-end test).
  const parentHelper = deps.env.VA_HELPER_ID;
  if (call.background && parentHelper !== undefined && parentHelper !== '') {
    deps.writeFile(join(helperFiles(deps.env, parentHelper).children, id), '');
  }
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

  // The tab is open: from here on, nothing may hand the task to the hidden helper as well (plan review N3).
  if (call.background) {
    log({ decision: 'started-background', why: 'background request', helper: id });
    return deny(startedReason(id));
  }

  const limits = deps.limits ?? DEFAULT_LIMITS;
  let outcome: WaitOutcome;
  try {
    outcome = await deps.waitFor(files, limits);
  } catch {
    outcome = { kind: 'timeout' };
  }
  log({ decision: `waited-${outcome.kind}`, why: 'waiting request', helper: id });
  switch (outcome.kind) {
    case 'answer':
      return deny(answerReason(id, outcome.text));
    case 'closed':
      return deny(closedReason(id));
    case 'timeout':
      safe(() => deps.writeFile(files.deliver, ''));
      return deny(timeoutReason(id, Math.round(limits.limitMs / 60_000), messageable));
    case 'never-started':
      // A tab that starts after all exits at once instead of doing the task twice.
      safe(() => deps.writeFile(files.cancelled, ''));
      return { systemMessage: fallbackWarning(`the tab did not start within ${Math.round(limits.startGraceMs / 1000)} seconds`) };
  }
}
