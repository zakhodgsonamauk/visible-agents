import { join } from 'node:path';
import type { HelperFiles } from './paths.ts';
import { guardAnswerMessage, guardClosedMessage } from './reasons.ts';
import { psQuote } from './tab.ts';

export interface GuardLogEntry {
  decision: string;
  why: string;
}

export interface GuardDeps {
  exists: (path: string) => boolean;
  readFile: (path: string) => string | null;
  writeFile: (path: string, content: string) => void;
  /** True once the helper's tab process has ended, or its pid now belongs to another process. */
  wrapperGone: () => boolean;
  /** Current messaging name of the session that started the helper, or null. */
  parentName: () => string | null;
  /** Sends `text` to the session named `name`; true when the sender reported success. */
  notify: (name: string, text: string) => Promise<boolean>;
  log: (entry: GuardLogEntry) => void;
  sleep: (ms: number) => Promise<void>;
}

export type GuardEnd = 'delivered' | 'closed' | 'reported-closed' | 'delivered-answer' | 'folder-gone';

export const GUARD_POLL_MS = 5_000;

/** Tells the starting session; with no messaging name there is nobody to tell, so it is only logged. */
async function tell(text: string, deps: GuardDeps): Promise<void> {
  const name = deps.parentName();
  if (name === null) {
    deps.log({ decision: 'guard-no-parent-name', why: 'starting session has no messaging name; nothing sent' });
    return;
  }
  let sent: boolean;
  try {
    sent = await deps.notify(name, text);
  } catch (error) {
    deps.log({ decision: 'guard-notify-failed', why: error instanceof Error ? error.message : String(error) });
    return;
  }
  deps.log(sent ? { decision: 'guard-notified', why: `sent to "${name}"` } : { decision: 'guard-notify-failed', why: `notifier for "${name}" failed` });
}

/**
 * One look at a message-answer helper (evaluation F2). Returns how the guard ends, or null to look again later.
 * The marker is written before the message goes out: the message can wake a parent helper, whose next Stop must
 * already see this child as done.
 */
export async function guardStep(id: string, files: HelperFiles, deps: GuardDeps): Promise<GuardEnd | null> {
  if (!deps.exists(files.dir)) return 'folder-gone';
  if (deps.exists(files.delivered)) return 'delivered';
  if (deps.exists(files.closed)) return 'closed';
  if (!deps.exists(files.exit) && !deps.wrapperGone()) return null;
  const answer = deps.readFile(files.answer);
  if (answer === null) {
    deps.writeFile(files.closed, '');
    deps.log({ decision: 'guard-closed', why: 'helper ended without an answer' });
    await tell(guardClosedMessage(id), deps);
    return 'reported-closed';
  }
  deps.writeFile(files.delivered, '');
  deps.log({ decision: 'guard-delivering', why: 'helper ended before its answer was delivered' });
  await tell(guardAnswerMessage(id, answer), deps);
  return 'delivered-answer';
}

/** Watches one message-answer helper until its answer is delivered or its end is reported. */
export async function runGuard(id: string, files: HelperFiles, deps: GuardDeps, pollMs = GUARD_POLL_MS): Promise<GuardEnd> {
  for (;;) {
    const end = await guardStep(id, files, deps);
    if (end !== null) {
      deps.log({ decision: `guard-exit-${end}`, why: 'guard finished' });
      return end;
    }
    await deps.sleep(pollMs);
  }
}

/** Longer messages go in a file, which the notifier reads and sends unchanged. */
export const NOTIFY_INLINE_LIMIT = 2_000;

export interface NotifyPlan {
  /** The notifier's prompt. */
  prompt: string;
  /** A file to write first, when the text is too long to put in the prompt. */
  messageFile?: { path: string; content: string };
}

export function notifyPlan(name: string, text: string, helperDir: string): NotifyPlan {
  const rule = `Send it once with SendMessage, then stop. Do nothing else and do not add anything to it.`;
  if (text.length <= NOTIFY_INLINE_LIMIT) {
    return {
      prompt: `Use the SendMessage tool to send the message between the two marker lines below, exactly as written, to the session named "${name}". ${rule}\n\n----- MESSAGE START -----\n${text}\n----- MESSAGE END -----\n`,
    };
  }
  const path = join(helperDir, 'notify-message.md');
  return {
    prompt: `Read the file ${path} in full. Then use the SendMessage tool to send its entire contents, exactly as written, to the session named "${name}". ${rule}\n`,
    messageFile: { path, content: text },
  };
}

/** The PowerShell script that runs the notifier; pwsh finds `claude` whether it is an .exe or an npm .cmd. */
export function notifierScript(promptFile: string, settingsFile: string, permissionMode: string | undefined): string {
  const mode = permissionMode === undefined ? '' : ` '--permission-mode' ${psQuote(permissionMode)}`;
  return [
    `$vaPrompt = [IO.File]::ReadAllText(${psQuote(promptFile)})`,
    `& claude '-p' '--model' 'haiku'${mode} '--settings' ${psQuote(settingsFile)} $vaPrompt`,
    `exit $(if ($null -ne $LASTEXITCODE) { $LASTEXITCODE } else { 1 })`,
    '',
  ].join('\n');
}

/** Settings for the notifier: lets it read the helper folder and send the message without asking. */
export function notifySettings(helperDir: string): string {
  return `${JSON.stringify({ permissions: { allow: ['SendMessage', 'ListAgents', 'Read'], additionalDirectories: [helperDir] } }, null, 2)}\n`;
}
