import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PENDING_QUIET_MS } from '../src/pending.ts';
import { waitForHelper, waitForStart, type WaitDeps } from '../src/wait.ts';

const limits = { limitMs: 5_000, startGraceMs: 1_000, pollMs: 500 };

function fake(over: Partial<WaitDeps> = {}): WaitDeps {
  let t = 0;
  return {
    readAnswer: () => null,
    readPending: () => null,
    quiet: () => false,
    hasExited: () => false,
    wrapperAlive: () => true,
    now: () => t,
    sleep: async (ms) => { t += ms; },
    ...over,
  };
}

test('returns the answer once it appears', async () => {
  let polls = 0;
  const outcome = await waitForHelper(fake({ readAnswer: () => (++polls >= 3 ? 'done' : null) }), limits);
  assert.deepEqual(outcome, { kind: 'answer', text: 'done' });
});

test('answer wins over a same-moment exit', async () => {
  const outcome = await waitForHelper(fake({ readAnswer: () => 'done', hasExited: () => true }), limits);
  assert.equal(outcome.kind, 'answer');
});

test('exit without answer means closed', async () => {
  assert.equal((await waitForHelper(fake({ hasExited: () => true }), limits)).kind, 'closed');
});

test('tab process gone means closed', async () => {
  assert.equal((await waitForHelper(fake({ wrapperAlive: () => false }), limits)).kind, 'closed');
});

test('tab that never records its pid means never-started after the grace period', async () => {
  assert.equal((await waitForHelper(fake({ wrapperAlive: () => null }), limits)).kind, 'never-started');
});

test('still working at the limit means timeout', async () => {
  assert.equal((await waitForHelper(fake(), limits)).kind, 'timeout');
});

test('a pid that appears late, within the grace period, keeps the wait going', async () => {
  let t = 0;
  const outcome = await waitForHelper(fake({ now: () => t, sleep: async (ms) => { t += ms; }, wrapperAlive: () => (t >= 500 ? true : null), readAnswer: () => (t >= 2_000 ? 'late' : null) }), limits);
  assert.deepEqual(outcome, { kind: 'answer', text: 'late' });
});

test('start wait: started as soon as the tab records its pid, even if it is already gone', async () => {
  let t = 0;
  const deps = fake({ now: () => t, sleep: async (ms) => { t += ms; }, wrapperAlive: () => (t >= 500 ? false : null) });
  assert.equal(await waitForStart(deps, limits), 'started');
  assert.equal(t, 500);
});

test('start wait: an exit file also means it started', async () => {
  assert.equal(await waitForStart(fake({ wrapperAlive: () => null, hasExited: () => true }), limits), 'started');
});

test('start wait: no pid within the grace period means never-started', async () => {
  let t = 0;
  assert.equal(await waitForStart(fake({ now: () => t, sleep: async (ms) => { t += ms; }, wrapperAlive: () => null }), limits), 'never-started');
  assert.equal(t, limits.startGraceMs);
});

// Evaluation B1: a reply given while a background job runs comes back once the helper has been quiet a while.
test('a pending reply is returned after the quiet period, marked as pending', async () => {
  let polls = 0;
  const asked: number[] = [];
  const outcome = await waitForHelper(fake({ readPending: () => 'interim but useful', quiet: (ms) => { asked.push(ms); return ++polls >= 3; } }), limits);
  assert.deepEqual(outcome, { kind: 'answer', text: 'interim but useful', pending: true });
  assert.equal(asked[0], PENDING_QUIET_MS);
});

test('a pending reply is not returned while the helper is still active', async () => {
  const outcome = await waitForHelper(fake({ readPending: () => 'interim', quiet: () => false }), limits);
  assert.equal(outcome.kind, 'timeout');
});

test('tab ended with only a pending reply: that reply is returned, not closed', async () => {
  assert.deepEqual(await waitForHelper(fake({ readPending: () => 'partial', hasExited: () => true }), limits), { kind: 'answer', text: 'partial', pending: true });
  assert.deepEqual(await waitForHelper(fake({ readPending: () => 'partial', wrapperAlive: () => false }), limits), { kind: 'answer', text: 'partial', pending: true });
});

test('a saved answer wins over a pending one', async () => {
  assert.deepEqual(await waitForHelper(fake({ readAnswer: () => 'final', readPending: () => 'interim', quiet: () => true }), limits), { kind: 'answer', text: 'final' });
});
