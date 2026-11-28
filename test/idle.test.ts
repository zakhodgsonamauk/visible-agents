import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDLE_MS, parseActivity, runIdleWatcher, shouldClose, type IdleWatcherDeps } from '../src/idle.ts';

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

function watcher(over: Partial<IdleWatcherDeps> = {}) {
  let t = 0;
  const killed: number[] = [];
  const deps: IdleWatcherDeps = {
    sleep: async (ms) => { t += ms; },
    now: () => t,
    exited: () => false,
    pidAlive: () => true,
    sameProcess: () => true,
    activity: () => ({ busy: false, at: 0 }),
    lastWrite: () => null,
    waitingOnHelpers: () => false,
    kill: () => { killed.push(t); },
    ...over,
  };
  return { deps, killed, time: () => t };
}

test('idle watcher: closes a quiet finished tab after 10 minutes', async () => {
  const w = watcher();
  assert.equal(await runIdleWatcher(w.deps), 'closed');
  assert.deepEqual(w.killed, [IDLE_MS]);
});

test('idle watcher: stops without killing once the tab is gone or claude has exited', async () => {
  const gone = watcher({ pidAlive: () => false });
  assert.equal(await runIdleWatcher(gone.deps), 'gone');
  const exited = watcher({ exited: () => true });
  assert.equal(await runIdleWatcher(exited.deps), 'gone');
  assert.deepEqual([...gone.killed, ...exited.killed], []);
});

test('idle watcher: claude exiting just before the kill means no kill', async () => {
  const w = watcher();
  // Still running at the top of the 10-minute check; exited by the time the kill would happen.
  let idleChecks = 0;
  w.deps.exited = () => w.time() >= IDLE_MS && idleChecks++ > 0;
  assert.equal(await runIdleWatcher(w.deps), 'gone');
  assert.deepEqual(w.killed, []);
});

test('idle watcher: a recycled pid (another start time) is never killed', async () => {
  const w = watcher({ sameProcess: () => false });
  assert.equal(await runIdleWatcher(w.deps), 'recycled');
  assert.deepEqual(w.killed, []);
});

test('idle watcher: keeps the tab open while a helper it started is still working', async () => {
  const w = watcher();
  w.deps.waitingOnHelpers = () => w.time() < IDLE_MS * 2;
  assert.equal(await runIdleWatcher(w.deps), 'closed');
  assert.deepEqual(w.killed, [IDLE_MS * 2]);
});
