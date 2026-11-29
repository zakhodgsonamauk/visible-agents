import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answeredPeerMessages, childReported, lastAssistantTextFrom } from '../src/transcript.ts';
import { guardAnswerMessage, guardClosedMessage, guardPendingMessage } from '../src/reasons.ts';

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

// Evaluation B2: messages from other sessions arrive as user lines with origin.kind "peer" (real helper transcripts).
const peer = (name: string, body: string) => line({ type: 'user', isMeta: true, origin: { kind: 'peer', from: 'uds:x', name, body }, message: { role: 'user', content: `Another Claude session sent a message: ${body}` } });

test('seen peer messages: every peer line already in the transcript counts (held messages are written only after the turn ends)', () => {
  const jsonl = [
    line({ type: 'user', origin: { kind: 'human' }, message: { content: 'start two helpers' } }),
    assistant({ type: 'text', text: 'started' }),
    peer('child-1', '10'),
    assistant({ type: 'text', text: 'got child-1, waiting on child-2' }),
    peer('child-2', '20'),
    'junk',
  ].join('\n');
  assert.deepEqual(answeredPeerMessages(jsonl), [{ name: 'child-1', body: '10' }, { name: 'child-2', body: '20' }]);
  assert.deepEqual(answeredPeerMessages(`${jsonl}\n${assistant({ type: 'text', text: 'both in' })}`), [{ name: 'child-1', body: '10' }, { name: 'child-2', body: '20' }]);
  assert.deepEqual(answeredPeerMessages(''), []);
});

test('a child has reported when its own message, or the guard\'s report about it, was answered', () => {
  assert.equal(childReported([{ name: 'child-1', body: '10' }], 'child-1'), true);
  assert.equal(childReported([{ name: 'child-1', body: '10' }], 'child-2'), false);
  assert.equal(childReported([{ name: 'va-scratch-62', body: guardClosedMessage('child-2') }], 'child-2'), true);
  assert.equal(childReported([{ name: 'va-scratch-62', body: guardAnswerMessage('child-2', 'x') }], 'child-2'), true);
  assert.equal(childReported([{ name: 'va-scratch-62', body: guardPendingMessage('child-2', 'x', true) }], 'child-2'), true);
  assert.equal(childReported([{ name: 'child-1', body: 'the helper "child-2" is still busy' }], 'child-2'), false, 'a mention is not a report');
});
