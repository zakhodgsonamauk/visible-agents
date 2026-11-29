import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDLE_MS, idleKillTargets, killIdleTab, parseActivity, runIdleWatcher, shouldClose, type IdleWatcherDeps } from '../src/idle.ts';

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

// Evaluation CQ1: Windows keeps a dead parent's pid in ParentProcessId, so a process left by an earlier owner of
// the tab's pid number would match. Only children created at or after the tab started are the tab's own.
test('idle kill targets: children created before the tab started are not the tab\'s', () => {
  const record = { pid: 100, startTime: '133000000000000000' };
  const children = [
    { pid: 201, created: '132999999999999999' },
    { pid: 202, created: '133000000000000000' },
    { pid: 203, created: '133000000000500000' },
  ];
  assert.deepEqual(idleKillTargets(record, children), [202, 203]);
});

test('idle kill targets: unknown start times fall back to the tab process itself', () => {
  assert.deepEqual(idleKillTargets({ pid: 100, startTime: null }, [{ pid: 201, created: '133000000000500000' }]), [100]);
  assert.deepEqual(idleKillTargets({ pid: 100, startTime: '133000000000000000' }, [{ pid: 201, created: null }]), [100], 'a child with no creation time is skipped');
  assert.deepEqual(idleKillTargets({ pid: 100, startTime: '133000000000000000' }, []), [100]);
  assert.deepEqual(idleKillTargets({ pid: 100, startTime: '133000000000000000' }, [{ pid: 201, created: '1' }]), [100], 'only older children: the tab itself');
});

test('idle kill: re-checks the tab process right before killing, and kills only the filtered targets', () => {
  const killed: number[] = [];
  const record = { pid: 100, startTime: '133000000000000000' };
  const children = () => [{ pid: 201, created: '1' }, { pid: 202, created: '133000000000000001' }];
  assert.equal(killIdleTab({ record: () => record, children, sameProcess: () => true, taskkill: (pid) => { killed.push(pid); } }), true);
  assert.deepEqual(killed, [202]);
  killed.length = 0;
  assert.equal(killIdleTab({ record: () => record, children, sameProcess: () => false, taskkill: (pid) => { killed.push(pid); } }), false);
  assert.equal(killed.length, 0);
  assert.equal(killIdleTab({ record: () => null, children, sameProcess: () => true, taskkill: (pid) => { killed.push(pid); } }), false);
  assert.equal(killed.length, 0);
});
