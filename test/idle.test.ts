import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDLE_MS, parseActivity, shouldClose } from '../src/idle.ts';

test('closes when idle for 10 minutes', () => {
  assert.equal(shouldClose({ busy: false, at: 0 }, IDLE_MS), true);
  assert.equal(shouldClose({ busy: false, at: 0 }, IDLE_MS - 1), false);
});

test('never closes while busy', () => {
  assert.equal(shouldClose({ busy: true, at: 0 }, IDLE_MS * 5), false);
  assert.equal(shouldClose({ busy: true, at: 0 }, IDLE_MS * 5, 0), false);
});

test('unknown activity never closes', () => {
  assert.equal(shouldClose(null, IDLE_MS * 5), false);
  assert.equal(shouldClose(null, IDLE_MS * 5, 0), false);
});

test('a recent transcript write keeps the tab open', () => {
  assert.equal(shouldClose({ busy: false, at: 0 }, IDLE_MS * 2, IDLE_MS * 2 - 1_000), false);
  assert.equal(shouldClose({ busy: false, at: 0 }, IDLE_MS * 2, IDLE_MS), true);
});

test('an old transcript write does not hide recent activity', () => {
  assert.equal(shouldClose({ busy: false, at: IDLE_MS }, IDLE_MS * 2 - 1, 0), false);
});

test('a custom idle time is honoured', () => {
  assert.equal(shouldClose({ busy: false, at: 0 }, 1_000, null, 1_000), true);
});

test('reads activity files, rejects junk', () => {
  assert.deepEqual(parseActivity('{"busy":false,"at":5}'), { busy: false, at: 5 });
  assert.equal(parseActivity('{"busy":"no"}'), null);
  assert.equal(parseActivity('junk'), null);
  assert.equal(parseActivity(null), null);
});

test('reads the transcript path only when it is a string', () => {
  assert.deepEqual(parseActivity('{"busy":false,"at":5,"transcript":"C:\\\\t.jsonl"}'), { busy: false, at: 5, transcript: 'C:\\t.jsonl' });
  assert.deepEqual(parseActivity('{"busy":false,"at":5,"transcript":7}'), { busy: false, at: 5 });
});
