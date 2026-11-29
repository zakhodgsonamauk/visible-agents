import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerReason, closedReason, fallbackWarning, startedReason, timeoutReason } from '../src/reasons.ts';

test('answer reason names the tab, forbids a retry and carries the answer last', () => {
  const reason = answerReason('sum-check-3f2a', 'The sum is 42.');
  assert.match(reason, /"sum-check-3f2a"/);
  assert.match(reason, /Do not start the helper again/);
  assert.ok(reason.endsWith('The sum is 42.'));
});

test('other reasons name the helper', () => {
  for (const reason of [startedReason('h-1'), timeoutReason('h-1', 60, true), timeoutReason('h-1', 60, false), closedReason('h-1')]) {
    assert.match(reason, /"h-1"/);
  }
  assert.match(timeoutReason('h-1', 60, true), /60 minutes/);
  assert.match(fallbackWarning('wt.exe missing'), /wt\.exe missing/);
});

test('timeout reason says the answer will arrive as a message only when the session can be messaged', () => {
  assert.match(timeoutReason('h-1', 60, true), /will arrive as a message/);
  assert.equal(timeoutReason('h-1', 60), timeoutReason('h-1', 60, true));
  const unmessageable = timeoutReason('h-1', 60, false);
  assert.doesNotMatch(unmessageable, /will arrive as a message/);
  assert.ok(unmessageable.endsWith('Its answer will stay in that tab; message the session named "h-1" to get it.'));
});
