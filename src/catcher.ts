import { helperFiles, type Env } from './paths.ts';
import { isRecord, str } from './util.ts';

export interface StopInput {
  transcript_path?: string;
  last_assistant_message?: string;
  stop_hook_active?: boolean;
  /** Claude Code's own background jobs still running (background shells, monitors); `[]` when none. */
  background_tasks?: unknown;
}

/** Handed back when a helper finished without any text reply, so the starting session never gets an empty result (plan review N5). */
export const EMPTY_ANSWER = '(The helper finished without writing a text reply. Look at its tab for what it did.)';

export interface CatcherDeps {
  exists: (path: string) => boolean;
  writeAtomic: (path: string, content: string) => void;
  remove: (path: string) => void;
  lastAssistantText: (transcriptPath: string) => string | null;
  startIdleWatcher: (id: string) => void;
  /** Current messaging name of a running session, or null. */
  sessionName: (sessionId: string) => string | null;
  /**
   * True while a background helper this helper started is still working, or its answer has not yet been read
   * and answered in this helper's transcript (evaluation B2).
   */
  waitingOnHelpers: (id: string, transcriptPath?: string) => boolean;
  now: () => number;
  log: (entry: { decision: string; why: string; helper?: string }) => void;
}

export interface StopOutput {
  decision: 'block';
  reason: string;
}

/** Only the helper's own interactive session counts; screenless runs inside a helper inherit VA_HELPER_ID. */
function helperIdOf(env: Env): string | null {
  const id = env.VA_HELPER_ID;
  return id !== undefined && id !== '' && env.CLAUDE_CODE_ENTRYPOINT === 'cli' ? id : null;
}

/** `answerFile` is given when the answer is an earlier reply, saved in that file, rather than the one just given. */
export function deliverInstruction(parentName: string, answerFile?: string): string {
  const what = answerFile === undefined ? 'your complete answer above' : `your answer, which is the full contents of the file ${answerFile},`;
  return `Now deliver your answer: the session that started you is not waiting for it. SendMessage ${what} unchanged, to the session named "${parentName}". Send it once.`;
}

/** Stop hook in a helper: saves the first finished reply as the answer. */
export function runCatcher(input: StopInput, env: Env, deps: CatcherDeps): StopOutput | null {
  const id = helperIdOf(env);
  if (id === null) return null;
  const files = helperFiles(env, id);
  const transcript = str(input.transcript_path);
  try {
    deps.writeAtomic(files.activity, JSON.stringify({ busy: false, at: deps.now(), ...(transcript === undefined ? {} : { transcript }) }));
  } catch {
    // Only the idle clock depends on it; it must not cost the answer (evaluation N12).
  }
  const fromTranscript = () => (transcript === undefined ? undefined : str(deps.lastAssistantText(transcript)));
  const reply = () => str(input.last_assistant_message) ?? fromTranscript() ?? EMPTY_ANSWER;
  const jobsRunning = Array.isArray(input.background_tasks) && input.background_tasks.length > 0;
  if (deps.exists(files.answer)) {
    if (!deps.exists(files.deliver) || deps.exists(files.delivered)) return null;
    if (deps.exists(files.deliveryAsked)) {
      // Asked but not sent: the helper may have held back an interim reply (real-tab test: a failed background job
      // made the first reply look final; the helper said FINISHED later, but the stale reply was what got sent).
      // A later genuine turn (not the reply to our own ask) with nothing still running replaces the answer, and the
      // helper is asked again. `delivered` is written only by an actual SendMessage (recordDelivery); if the helper
      // never sends, its guard delivers the answer when the tab closes.
      if (input.stop_hook_active === true || jobsRunning || deps.waitingOnHelpers(id, transcript)) return null;
      const latest = str(input.last_assistant_message) ?? fromTranscript();
      if (latest !== undefined) deps.writeAtomic(files.answer, latest);
      return askDelivery(id, env, deps, files.answer);
    }
    // Saved without being asked to send it: caught on an already-blocked Stop, or the wait limit passed later (N1, N2).
    return askDelivery(id, env, deps, files.answer);
  }
  // A reply given while its own helpers are still working, or before their answers have been read, is an interim
  // one; the answer comes after theirs (evaluation B2). Likewise a reply given while Claude Code's own background
  // jobs run (end-to-end test: a background sleep). Either is kept as a pending answer, because the job may never
  // end (a dev server) or a message may never come; the guard or the waiting gatekeeper hands it back after a quiet
  // period once no helper of its own is still working (evaluation B1).
  const waitingOnHelpers = deps.waitingOnHelpers(id, transcript);
  if (waitingOnHelpers || jobsRunning) {
    deps.writeAtomic(files.answerPending, reply());
    return null;
  }

  deps.writeAtomic(files.answer, reply());
  if (deps.exists(files.answerPending)) deps.remove(files.answerPending);
  deps.startIdleWatcher(id);

  // Not when the waiting gatekeeper saw this answer at its time limit and returned it itself (evaluation R2-N1).
  return deps.exists(files.deliver) && !deps.exists(files.delivered) ? askDelivery(id, env, deps) : null;
}

/** Blocks the Stop once with the delivery instruction. The delivery-asked marker, not stop_hook_active, prevents a loop. */
function askDelivery(id: string, env: Env, deps: CatcherDeps, answerFile?: string): StopOutput | null {
  const parent = str(env.VA_PARENT_SESSION);
  const parentName = parent === undefined ? null : deps.sessionName(parent);
  if (parentName === null) {
    // Asked again at the next Stop, and the guard tries once more when the helper ends (evaluation N3).
    deps.log({ decision: 'deliver-skipped', why: 'starting session has no messaging name now', helper: id });
    return null;
  }
  deps.writeAtomic(helperFiles(env, id).deliveryAsked, '');
  return { decision: 'block', reason: deliverInstruction(parentName, answerFile) };
}

/** The recipient named in a SendMessage call (`to`, as in real transcripts, or `recipient`), or undefined. */
function sendRecipient(input: unknown): string | undefined {
  if (!isRecord(input) || !isRecord(input.tool_input)) return undefined;
  return str(input.tool_input.to) ?? str(input.tool_input.recipient);
}

/**
 * PostToolUse hook on SendMessage in a helper: once asked to deliver, a send to the starting session marks the
 * answer delivered. A send to another session name does not (evaluation R2-N2). When the recipient cannot be
 * checked (no field, an address instead of a name, or no current name for the starting session), a send counts,
 * as before: a missed marker only means the guard sends the answer again when the tab ends.
 */
export function recordDelivery(env: Env, deps: Pick<CatcherDeps, 'exists' | 'writeAtomic' | 'sessionName'>, input?: unknown): void {
  const id = helperIdOf(env);
  if (id === null) return;
  const files = helperFiles(env, id);
  if (!deps.exists(files.deliveryAsked)) return;
  const recipient = sendRecipient(input);
  if (recipient !== undefined && !recipient.includes(':')) {
    const parent = str(env.VA_PARENT_SESSION);
    const parentName = parent === undefined ? null : deps.sessionName(parent);
    if (parentName !== null && parentName !== recipient) return;
  }
  deps.writeAtomic(files.delivered, '');
}

/** UserPromptSubmit hook in a helper: the person typed something, so it is busy and the idle clock restarts. */
export function recordActivity(env: Env, deps: Pick<CatcherDeps, 'writeAtomic' | 'now'>): void {
  const id = helperIdOf(env);
  if (id === null) return;
  deps.writeAtomic(helperFiles(env, id).activity, JSON.stringify({ busy: true, at: deps.now() }));
}
