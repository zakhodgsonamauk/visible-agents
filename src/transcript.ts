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
