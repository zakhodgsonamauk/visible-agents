import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliverInstruction, EMPTY_ANSWER, recordActivity, recordDelivery, runCatcher, type CatcherDeps } from '../src/catcher.ts';
import { helperFiles } from '../src/paths.ts';

const env = { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'cli', VA_HELPER_ID: 'h-1', VA_PARENT_SESSION: 'parent-id' };
const files = helperFiles(env, 'h-1');

function fake(existing: string[] = [], over: Partial<CatcherDeps> = {}) {
  const written = new Map<string, string>();
  const present = new Set(existing);
  const watchers: string[] = [];
  const asked: string[] = [];
  const logs: { decision: string; why: string }[] = [];
  const removed: string[] = [];
  const deps: CatcherDeps = {
    log: (entry) => { logs.push(entry); },
    exists: (path) => present.has(path) || written.has(path),
    writeAtomic: (path, content) => { written.set(path, content); },
    remove: (path) => { written.delete(path); present.delete(path); removed.push(path); },
    lastAssistantText: () => 'from transcript',
    startIdleWatcher: (id) => { watchers.push(id); },
    sessionName: (sessionId) => { asked.push(sessionId); return 'va-scratch-10'; },
    waitingOnHelpers: () => false,
    now: () => 1000,
    ...over,
  };
  return { deps, written, watchers, asked, logs, removed };
}

test('does nothing outside a helper, or in a screenless run inside one', () => {
  const f = fake();
  assert.equal(runCatcher({}, { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'cli' }, f.deps), null);
  assert.equal(runCatcher({}, { ...env, VA_HELPER_ID: '' }, f.deps), null);
  assert.equal(runCatcher({}, { ...env, CLAUDE_CODE_ENTRYPOINT: 'sdk-ts' }, f.deps), null);
  assert.equal(f.written.size, 0);
});

test('first finished reply becomes the answer, marks idle and starts the idle closer', () => {
  const f = fake();
  assert.equal(runCatcher({ last_assistant_message: 'The sum is 42.' }, env, f.deps), null);
  assert.equal(f.written.get(files.answer), 'The sum is 42.');
  assert.deepEqual(JSON.parse(f.written.get(files.activity) ?? ''), { busy: false, at: 1000 });
  assert.deepEqual(f.watchers, ['h-1']);
});

test('activity records the transcript, so its writes count as activity', () => {
  const f = fake();
  runCatcher({ last_assistant_message: 'x', transcript_path: 'C:\\t.jsonl' }, env, f.deps);
  assert.deepEqual(JSON.parse(f.written.get(files.activity) ?? ''), { busy: false, at: 1000, transcript: 'C:\\t.jsonl' });
});

test('falls back to the transcript when the reply is not in the input, or is empty', () => {
  const f = fake();
  runCatcher({ transcript_path: 'C:\\t.jsonl' }, env, f.deps);
  assert.equal(f.written.get(files.answer), 'from transcript');
  const g = fake();
  runCatcher({ last_assistant_message: '', transcript_path: 'C:\\t.jsonl' }, env, g.deps);
  assert.equal(g.written.get(files.answer), 'from transcript');
});

test('no text anywhere: a placeholder answer, never an empty one', () => {
  const f = fake([], { lastAssistantText: () => null });
  runCatcher({ last_assistant_message: '', transcript_path: 'C:\\t.jsonl' }, env, f.deps);
  assert.equal(f.written.get(files.answer), EMPTY_ANSWER);
  const g = fake();
  runCatcher({}, env, g.deps);
  assert.equal(g.written.get(files.answer), EMPTY_ANSWER);
  const h = fake([], { lastAssistantText: () => '' });
  runCatcher({ transcript_path: 'C:\\t.jsonl' }, env, h.deps);
  assert.equal(h.written.get(files.answer), EMPTY_ANSWER);
});

test('a failed activity write does not stop the answer being saved', () => {
  const f = fake();
  const write = f.deps.writeAtomic;
  f.deps.writeAtomic = (path, content) => {
    if (path === files.activity) throw new Error('EBUSY');
    write(path, content);
  };
  runCatcher({ last_assistant_message: 'Saved anyway.' }, env, f.deps);
  assert.equal(f.written.get(files.answer), 'Saved anyway.');
});

test('later replies only update activity', () => {
  const f = fake([files.answer]);
  runCatcher({ last_assistant_message: 'later' }, env, f.deps);
  assert.equal(f.written.has(files.answer), false);
  assert.ok(f.written.has(files.activity));
  assert.deepEqual(f.watchers, []);
});

test('message delivery: blocks the stop once with an instruction naming the starting session', () => {
  const f = fake([files.deliver]);
  const output = runCatcher({ last_assistant_message: 'x' }, env, f.deps);
  assert.equal(output?.decision, 'block');
  assert.equal(output?.reason, deliverInstruction('va-scratch-10'));
  assert.match(output?.reason ?? '', /"va-scratch-10"/);
  assert.deepEqual(f.asked, ['parent-id']);
  assert.ok(f.written.has(files.deliveryAsked));
  assert.equal(f.written.has(files.delivered), false, 'not delivered until the delivery turn has ended');
});

test('message delivery: the Stop after the delivery turn does not mark it delivered (only an actual send does), and nothing more is asked', () => {
  const f = fake([files.deliver, files.answer, files.deliveryAsked]);
  assert.equal(runCatcher({ last_assistant_message: 'I will hold the message.', stop_hook_active: true }, env, f.deps), null);
  assert.equal(f.written.has(files.delivered), false);
  assert.equal(f.written.has(files.answer), false);
  const later = fake([files.deliver, files.answer, files.deliveryAsked, files.delivered]);
  assert.equal(runCatcher({ last_assistant_message: 'follow-up reply' }, env, later.deps), null);
  assert.equal(later.written.has(files.delivered), false);
});

test('a reply given while Claude Code background jobs are still running is not the answer', () => {
  const f = fake([files.deliver]);
  const running = [{ id: 'bf9da75zp', type: 'shell', description: 'Sleep 240 seconds in background' }];
  assert.equal(runCatcher({ last_assistant_message: 'Sleep running in background.', background_tasks: running }, env, f.deps), null);
  assert.equal(f.written.has(files.answer), false);
  assert.deepEqual(f.watchers, []);
  const done = fake([files.deliver]);
  assert.equal(runCatcher({ last_assistant_message: 'DONE', background_tasks: [] }, env, done.deps)?.decision, 'block');
  assert.equal(done.written.get(files.answer), 'DONE');
});

test('an actual send after being asked marks the answer delivered; a send before that does not', () => {
  const asked = fake([files.deliveryAsked]);
  recordDelivery(env, asked.deps);
  assert.ok(asked.written.has(files.delivered));
  const notAsked = fake();
  recordDelivery(env, notAsked.deps);
  assert.equal(notAsked.written.has(files.delivered), false);
  const outside = fake([files.deliveryAsked]);
  recordDelivery({ ...env, VA_HELPER_ID: '' }, outside.deps);
  assert.equal(outside.written.size, 0);
});

test('message delivery: asked even when the answer is caught on a Stop another hook already blocked (stop_hook_active)', () => {
  const f = fake([files.deliver]);
  assert.equal(runCatcher({ last_assistant_message: 'x', stop_hook_active: true }, env, f.deps)?.decision, 'block');
  assert.equal(f.written.get(files.answer), 'x');
});

test('message delivery: an answer saved before delivery was needed (wait limit passed) is asked for at the next Stop', () => {
  const f = fake([files.deliver, files.answer]);
  const reason = runCatcher({ last_assistant_message: 'later' }, env, f.deps)?.reason;
  assert.equal(reason, deliverInstruction('va-scratch-10', files.answer));
  assert.ok(reason?.includes(files.answer), 'points at the saved answer, not the reply just given');
  assert.ok(f.written.has(files.deliveryAsked));
});

test('message delivery: no block when the starting session has no messaging name, and it is logged', () => {
  const f = fake([files.deliver], { sessionName: () => null });
  assert.equal(runCatcher({ last_assistant_message: 'x' }, env, f.deps), null);
  assert.equal(f.written.get(files.answer), 'x');
  assert.equal(f.written.has(files.deliveryAsked), false, 'asked again at a later Stop');
  assert.equal(f.logs.at(-1)?.decision, 'deliver-skipped');
});

test('message delivery: no block without the deliver flag, or without a parent session', () => {
  assert.equal(runCatcher({ last_assistant_message: 'x' }, env, fake().deps), null);
  const noParent = { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'cli', VA_HELPER_ID: 'h-1' };
  assert.equal(runCatcher({ last_assistant_message: 'x' }, noParent, fake([files.deliver]).deps), null);
});

test('a typed prompt marks the helper busy', () => {
  const f = fake();
  recordActivity(env, f.deps);
  assert.deepEqual(JSON.parse(f.written.get(files.activity) ?? ''), { busy: true, at: 1000 });
});

test('a typed prompt outside a helper does nothing', () => {
  const f = fake();
  recordActivity({ LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'cli' }, f.deps);
  assert.equal(f.written.size, 0);
});

test('a reply given while its own helpers are still working is not the answer', () => {
  const f = fake([files.deliver], { waitingOnHelpers: (id) => id === 'h-1' });
  assert.equal(runCatcher({ last_assistant_message: 'Waiting on my helper.' }, env, f.deps), null);
  assert.equal(f.written.has(files.answer), false);
  assert.ok(f.written.has(files.activity));
  assert.deepEqual(f.watchers, []);
});

// Evaluation B1: a reply given while background jobs run is kept as a pending answer, so it is not lost if the
// job never ends; the guard or the waiting gatekeeper promotes it after a quiet period.
test('background jobs running: the reply is saved as a pending answer, not as the answer', () => {
  const f = fake([files.deliver]);
  const running = [{ id: 'b1', type: 'shell', description: 'npm run dev' }];
  assert.equal(runCatcher({ last_assistant_message: 'Server started; here is the summary.', background_tasks: running }, env, f.deps), null);
  assert.equal(f.written.get(files.answerPending), 'Server started; here is the summary.');
  assert.equal(f.written.has(files.answer), false);
  assert.deepEqual(f.watchers, []);
  assert.equal(f.written.has(files.deliveryAsked), false, 'not asked to deliver a pending reply');
});

test('background jobs done: a later reply is the answer and the pending one is removed', () => {
  const f = fake([files.deliver, files.answerPending]);
  assert.equal(runCatcher({ last_assistant_message: 'All done.', background_tasks: [] }, env, f.deps)?.decision, 'block');
  assert.equal(f.written.get(files.answer), 'All done.');
  assert.deepEqual(f.removed, [files.answerPending]);
  assert.deepEqual(f.watchers, ['h-1']);
});

test('no pending answer: nothing to remove', () => {
  const f = fake();
  runCatcher({ last_assistant_message: 'x' }, env, f.deps);
  assert.deepEqual(f.removed, []);
});

test('evaluation B2: the parent\'s transcript is passed to the children check, and an interim reply is kept as pending', () => {
  const seen: (string | undefined)[] = [];
  const f = fake([files.deliver], { waitingOnHelpers: (_id, transcript) => { seen.push(transcript); return true; } });
  assert.equal(runCatcher({ last_assistant_message: 'got C1, waiting on C2', transcript_path: 'C:\\p.jsonl' }, env, f.deps), null);
  assert.deepEqual(seen, ['C:\\p.jsonl']);
  assert.equal(f.written.has(files.answer), false);
  assert.equal(f.written.get(files.answerPending), 'got C1, waiting on C2', 'kept, in case the last message never comes');
  assert.equal(f.written.has(files.deliveryAsked), false);
});

test('evaluation R2-N1: an answer the waiting gatekeeper already returned (delivered written) is not asked for again', () => {
  const f = fake([files.deliver, files.delivered]);
  assert.equal(runCatcher({ last_assistant_message: 'The sum is 42.' }, env, f.deps), null);
  assert.equal(f.written.get(files.answer), 'The sum is 42.');
  assert.equal(f.written.has(files.deliveryAsked), false);
});

test('evaluation R2-N2: a send counts as delivery only when it went to the starting session\'s current name', () => {
  const to = (recipient: unknown) => ({ tool_name: 'SendMessage', tool_input: { to: recipient, message: 'x' } });
  const right = fake([files.deliveryAsked]);
  recordDelivery(env, right.deps, to('va-scratch-10'));
  assert.ok(right.written.has(files.delivered));
  const wrong = fake([files.deliveryAsked]);
  recordDelivery(env, wrong.deps, to('some-other-session'));
  assert.equal(wrong.written.has(files.delivered), false);
  const recipientField = fake([files.deliveryAsked]);
  recordDelivery(env, recipientField.deps, { tool_input: { recipient: 'some-other-session' } });
  assert.equal(recipientField.written.has(files.delivered), false, 'the "recipient" field is read too');
});

test('evaluation R2-N2: when the recipient cannot be checked, a send still counts (as before)', () => {
  for (const input of [undefined, {}, { tool_input: {} }, { tool_input: { to: 'uds:\\\\.\\pipe\\LOCAL\\cc-msg-1' } }]) {
    const f = fake([files.deliveryAsked]);
    recordDelivery(env, f.deps, input);
    assert.ok(f.written.has(files.delivered), JSON.stringify(input));
  }
  const noName = fake([files.deliveryAsked], { sessionName: () => null });
  recordDelivery(env, noName.deps, { tool_input: { to: 'anyone' } });
  assert.ok(noName.written.has(files.delivered), 'the starting session\'s name is unknown');
});

test('asked but not sent: a later genuine reply with nothing running replaces the answer and is asked again', () => {
  const f = fake([files.deliver, files.answer, files.deliveryAsked]);
  const output = runCatcher({ last_assistant_message: 'FINISHED', background_tasks: [] }, env, f.deps);
  assert.equal(f.written.get(files.answer), 'FINISHED');
  assert.equal(output?.decision, 'block');
});

test('asked but not sent: the reply to our own ask, or a reply while jobs run, leaves the answer alone', () => {
  const held = fake([files.deliver, files.answer, files.deliveryAsked]);
  assert.equal(runCatcher({ last_assistant_message: 'Not finished, holding the message.', stop_hook_active: true }, env, held.deps), null);
  assert.equal(held.written.has(files.answer), false);
  const busy = fake([files.deliver, files.answer, files.deliveryAsked]);
  const running = [{ id: 'b1', type: 'shell' }];
  assert.equal(runCatcher({ last_assistant_message: 'Rerunning the job.', background_tasks: running }, env, busy.deps), null);
  assert.equal(busy.written.has(files.answer), false);
});
