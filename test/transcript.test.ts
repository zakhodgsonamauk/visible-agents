import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastAssistantTextFrom } from '../src/transcript.ts';

const line = (o: unknown) => JSON.stringify(o);
const assistant = (...content: unknown[]) => line({ type: 'assistant', message: { content } });

test('joins the text of the trailing assistant lines, one line per content block', () => {
  const jsonl = [
    assistant({ type: 'text', text: 'first' }),
    line({ type: 'user', message: { content: 'hi' } }),
    assistant({ type: 'text', text: 'part 1' }),
    assistant({ type: 'tool_use', name: 'x' }),
    assistant({ type: 'text', text: 'part 2' }),
    'not json',
    '',
  ].join('\n');
  assert.equal(lastAssistantTextFrom(jsonl), 'part 1\npart 2');
});

test('several text blocks in one line are joined too', () => {
  const jsonl = assistant({ type: 'text', text: 'a' }, { type: 'tool_use', name: 'x' }, { type: 'text', text: 'b' });
  assert.equal(lastAssistantTextFrom(jsonl), 'a\nb');
});

test('trailing tool-only lines are skipped back to the last text', () => {
  const jsonl = [
    line({ type: 'user', message: { content: 'hi' } }),
    assistant({ type: 'text', text: 'answer' }),
    assistant({ type: 'tool_use', name: 'y' }),
    line({ type: 'system', content: 'note' }),
  ].join('\n');
  assert.equal(lastAssistantTextFrom(jsonl), 'answer');
});

test('no assistant text gives null', () => {
  assert.equal(lastAssistantTextFrom(line({ type: 'user', message: { content: 'hi' } })), null);
  assert.equal(lastAssistantTextFrom(''), null);
});
