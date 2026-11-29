import { guardReportPrefixes } from './reasons.ts';
import { isRecord } from './util.ts';

/**
 * Text of the helper's last reply, from its transcript. Fallback when the Stop input has no
 * last_assistant_message. Claude Code writes one line per content block, so the text of every assistant line
 * after the last user line is joined (plan review N16).
 */
export function lastAssistantTextFrom(jsonl: string): string | null {
  const lines = jsonl.split('\n').filter((line) => line.trim() !== '');
  const texts: string[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    let entry: unknown;
    try {
      entry = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (!isRecord(entry)) continue;
    if (entry.type === 'assistant' && isRecord(entry.message) && Array.isArray(entry.message.content)) {
      const blockTexts = entry.message.content.flatMap((block: unknown) =>
        isRecord(block) && block.type === 'text' && typeof block.text === 'string' ? [block.text] : []);
      texts.unshift(...blockTexts);
      continue;
    }
    if (entry.type === 'user' && texts.length > 0) break;
  }
  return texts.length > 0 ? texts.join('\n') : null;
}

/** A message from another session, as Claude Code records it: `origin.name` is the sender's session name. */
export interface PeerMessage {
  name: string | undefined;
  body: string | undefined;
}

/**
 * Messages from other sessions this session has seen: user lines with `origin.kind` "peer" (checked in real helper
 * transcripts). A message that arrives during a turn is held and written only after that turn's Stop hooks have run,
 * so any message already in the transcript at Stop time was part of this or an earlier turn (evaluation B2).
 * Requiring an assistant line after it was wrong: at Stop time the final reply is not yet in the transcript
 * (real-tab test: a correct final answer was missed and only sent by the guard's 5-minute fallback).
 */
export function answeredPeerMessages(jsonl: string): PeerMessage[] {
  const seen: PeerMessage[] = [];
  for (const text of jsonl.split('\n')) {
    let entry: unknown;
    try {
      entry = JSON.parse(text);
    } catch {
      continue;
    }
    if (isRecord(entry) && entry.type === 'user' && isRecord(entry.origin) && entry.origin.kind === 'peer') {
      const { name, body } = entry.origin;
      seen.push({ name: typeof name === 'string' ? name : undefined, body: typeof body === 'string' ? body : undefined });
    }
  }
  return seen;
}

/** True once a child's own message (its session name is its helper id), or the guard's report about it, was answered. */
export function childReported(messages: PeerMessage[], childId: string): boolean {
  const prefixes = guardReportPrefixes(childId);
  return messages.some((message) => message.name === childId || prefixes.some((prefix) => message.body?.startsWith(prefix) === true));
}
