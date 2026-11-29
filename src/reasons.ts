/** Said when a reply was handed back while a background job the helper started was still running (evaluation B1). */
export const BACKGROUND_NOTE = 'Note: the helper gave this reply while a background job or helper it started was still running, so it may still be working in its tab.';

export function answerReason(id: string, answer: string, backgroundRunning = false): string {
  return [
    `This helper did not run hidden. It ran as a visible Claude Code session in a Windows Terminal tab named "${id}", and it has finished.`,
    "Its answer is below. Treat it as this helper's result. Do not start the helper again.",
    ...(backgroundRunning ? [BACKGROUND_NOTE] : []),
    `For follow-up questions, message the session named "${id}" with SendMessage.`,
    '',
    `--- answer from ${id} ---`,
    answer,
  ].join('\n');
}

export function startedReason(id: string): string {
  return `This helper did not run hidden. It started as a visible Claude Code session in a Windows Terminal tab named "${id}" and is working now. Do not start it again. Its answer will arrive as a message from that session; carry on meanwhile.`;
}

/** `messageable` is false when the starting session has no messaging name, so the helper cannot send its answer. */
export function timeoutReason(id: string, minutes: number, messageable = true): string {
  const start = `The visible helper "${id}" is still working in its Windows Terminal tab after ${minutes} minutes. Do not start it again.`;
  return messageable
    ? `${start} Its answer will arrive as a message from that session.`
    : `${start} Its answer will stay in that tab; message the session named "${id}" to get it.`;
}

export function closedReason(id: string): string {
  return `The visible helper "${id}" closed before giving an answer (it crashed or its tab was closed). Decide whether to start a new helper for this task or carry on without it.`;
}

/**
 * Sent by the guard's notifier when a message-answer helper ended without an answer. `exitCode` is claude's code
 * from exit.json; the tab script always exits 0, so this is the only place a startup error shows (evaluation R2-N8).
 */
export function guardClosedMessage(id: string, exitCode: number | null = null): string {
  const code = exitCode === null ? '' : ` Claude in that tab ended with exit code ${exitCode}${exitCode === 0 ? '' : ', so it may have failed to start or crashed'}.`;
  return `Message from visible-agents about the helper "${id}": ${closedReason(id)}${code}`;
}

/** Sent by the guard's notifier when a message-answer helper ended after answering but before sending it. */
export function guardAnswerMessage(id: string, answer: string): string {
  return [
    `This is the answer of the visible helper "${id}". The helper closed before it sent it, so visible-agents is delivering it instead.`,
    "Treat it as that helper's result. Do not start the helper again.",
    '',
    `--- answer from ${id} ---`,
    answer,
  ].join('\n');
}

/**
 * Sent by the guard when it hands back a reply given while a background job still ran (evaluation B1): after a quiet
 * period with the tab still open, or because the tab ended before a later reply.
 */
export function guardPendingMessage(id: string, answer: string, tabClosed: boolean): string {
  const how = tabClosed
    ? 'The helper closed before it gave a later reply, so visible-agents is delivering this one.'
    : 'The helper has been quiet for 5 minutes since, so visible-agents is delivering it. Its tab is still open.';
  return [
    `This is the answer of the visible helper "${id}". It gave this reply while a background job or helper it started was still running. ${how}`,
    "Treat it as that helper's result. Do not start the helper again.",
    '',
    `--- answer from ${id} ---`,
    answer,
  ].join('\n');
}

/** How every guard message about a helper starts; a parent helper recognises the report by it (evaluation B2). */
export function guardReportPrefixes(id: string): string[] {
  return [`Message from visible-agents about the helper "${id}":`, `This is the answer of the visible helper "${id}".`];
}

export function fallbackWarning(why: string): string {
  return `visible-agents: could not open a tab for this helper (${why}), so it runs hidden as usual.`;
}
