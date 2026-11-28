export function answerReason(id: string, answer: string): string {
  return [
    `This helper did not run hidden. It ran as a visible Claude Code session in a Windows Terminal tab named "${id}", and it has finished.`,
    "Its answer is below. Treat it as this helper's result. Do not start the helper again.",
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

/** Sent by the guard's notifier when a message-answer helper ended without an answer. */
export function guardClosedMessage(id: string): string {
  return `Message from visible-agents about the helper "${id}": ${closedReason(id)}`;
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

export function fallbackWarning(why: string): string {
  return `visible-agents: could not open a tab for this helper (${why}), so it runs hidden as usual.`;
}
