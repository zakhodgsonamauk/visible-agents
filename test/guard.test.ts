import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { guardStep, notifierScript, notifyPlan, notifySettings, NOTIFY_INLINE_LIMIT, runGuard, type GuardDeps, type GuardLogEntry } from '../src/guard.ts';
import { helperFiles } from '../src/paths.ts';
import { guardAnswerMessage, guardClosedMessage } from '../src/reasons.ts';

const files = helperFiles({ LOCALAPPDATA: 'C:\\L' }, 'h-1');

function fake(existing: string[] = [], over: Partial<GuardDeps> = {}) {
  const present = new Set([files.dir, ...existing]);
  const contents = new Map<string, string>();
  const sent: { name: string; text: string; markers: string[] }[] = [];
  const logs: GuardLogEntry[] = [];
  let sleeps = 0;
  const deps: GuardDeps = {
    exists: (path) => present.has(path),
    readFile: (path) => contents.get(path) ?? null,
    writeFile: (path, content) => { present.add(path); contents.set(path, content); },
    wrapperGone: () => false,
    parentName: () => 'parent-name',
    notify: async (name, text) => {
      sent.push({ name, text, markers: [files.closed, files.delivered].filter((path) => present.has(path)) });
      return true;
    },
    log: (entry) => { logs.push(entry); },
    sleep: async () => { sleeps++; },
    ...over,
  };
  return { deps, present, contents, sent, logs, sleeps: () => sleeps };
}

test('guard: an answer already delivered ends the guard without a message', async () => {
  const f = fake([files.delivered]);
  assert.equal(await runGuard('h-1', files, f.deps), 'delivered');
  assert.deepEqual(f.sent, []);
  assert.equal(f.logs.at(-1)?.decision, 'guard-exit-delivered');
});

test('guard: keeps watching while the helper runs, and ends once its answer is delivered', async () => {
  const f = fake();
  f.deps.sleep = async () => { if (f.sleeps() === 0) f.present.add(files.delivered); };
  let polls = 0;
  f.deps.wrapperGone = () => { polls++; return false; };
  assert.equal(await runGuard('h-1', files, f.deps), 'delivered');
  assert.equal(polls, 1);
  assert.deepEqual(f.sent, []);
});

test('guard: helper ended without an answer (claude exited): marks it closed, then tells the starting session', async () => {
  const f = fake([files.exit]);
  assert.equal(await guardStep('h-1', files, f.deps), 'reported-closed');
  assert.ok(f.present.has(files.closed));
  assert.deepEqual(f.sent, [{ name: 'parent-name', text: guardClosedMessage('h-1'), markers: [files.closed] }]);
  assert.match(f.sent[0].text, /"h-1" closed before giving an answer/);
  assert.ok(f.logs.some((entry) => entry.decision === 'guard-notified'));
});

test('guard: tab closed by hand (process gone, no exit file) counts as ended too', async () => {
  const f = fake([], { wrapperGone: () => true });
  assert.equal(await guardStep('h-1', files, f.deps), 'reported-closed');
});

test('guard: helper ended after answering but before sending it: marks it delivered, then sends the answer', async () => {
  const f = fake([], { wrapperGone: () => true });
  f.contents.set(files.answer, 'The sum is 42.');
  f.present.add(files.answer);
  assert.equal(await guardStep('h-1', files, f.deps), 'delivered-answer');
  assert.ok(f.present.has(files.delivered));
  assert.equal(f.present.has(files.closed), false);
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].text, guardAnswerMessage('h-1', 'The sum is 42.'));
  assert.match(f.sent[0].text, /answer of the visible helper "h-1"/);
  assert.match(f.sent[0].text, /closed before it sent it/);
  assert.ok(f.sent[0].text.endsWith('The sum is 42.'));
  assert.deepEqual(f.sent[0].markers, [files.delivered], 'marker written before the message, so a woken parent sees it');
});

test('guard: starting session has no messaging name: the marker is still written and the skip is logged', async () => {
  const f = fake([files.exit], { parentName: () => null });
  assert.equal(await guardStep('h-1', files, f.deps), 'reported-closed');
  assert.ok(f.present.has(files.closed));
  assert.deepEqual(f.sent, []);
  assert.ok(f.logs.some((entry) => entry.decision === 'guard-no-parent-name'));
});

test('guard: a failing notifier is logged and the guard still ends', async () => {
  const failed = fake([files.exit], { notify: async () => false });
  assert.equal(await guardStep('h-1', files, failed.deps), 'reported-closed');
  assert.ok(failed.logs.some((entry) => entry.decision === 'guard-notify-failed'));
  const threw = fake([files.exit], { notify: async () => { throw new Error('spawn pwsh ENOENT'); } });
  assert.equal(await guardStep('h-1', files, threw.deps), 'reported-closed');
  assert.match(threw.logs.find((entry) => entry.decision === 'guard-notify-failed')?.why ?? '', /ENOENT/);
});

test('guard: already reported closed, or folder pruned: ends without writing or sending', async () => {
  const closed = fake([files.closed, files.exit]);
  assert.equal(await guardStep('h-1', files, closed.deps), 'closed');
  assert.deepEqual(closed.sent, []);
  const pruned = fake([], { exists: () => false });
  assert.equal(await guardStep('h-1', files, pruned.deps), 'folder-gone');
  assert.deepEqual(pruned.sent, []);
});

test('notifier prompt: a short message goes inline, between marker lines, with the session name', () => {
  const plan = notifyPlan('parent-name', 'hello there', 'C:\\h');
  assert.equal(plan.messageFile, undefined);
  assert.match(plan.prompt, /SendMessage/);
  assert.match(plan.prompt, /"parent-name"/);
  assert.match(plan.prompt, /MESSAGE START -----\nhello there\n----- MESSAGE END/);
});

test('notifier prompt: a long message goes in a file the notifier reads and sends unchanged', () => {
  const long = 'x'.repeat(NOTIFY_INLINE_LIMIT + 1);
  const plan = notifyPlan('parent-name', long, 'C:\\h');
  assert.deepEqual(plan.messageFile, { path: join('C:\\h', 'notify-message.md'), content: long });
  assert.ok(plan.prompt.includes(join('C:\\h', 'notify-message.md')));
  assert.equal(plan.prompt.includes(long), false);
  assert.match(plan.prompt, /exactly as written/);
});

test('notifier script: a scripted haiku run with the settings, permission mode and prompt file', () => {
  const script = notifierScript('C:\\h\\notify-prompt.md', 'C:\\h\\notify-settings.json', 'acceptEdits');
  assert.match(script, /\$vaPrompt = \[IO\.File\]::ReadAllText\('C:\\h\\notify-prompt\.md'\)/);
  assert.match(script, /& claude '-p' '--model' 'haiku' '--permission-mode' 'acceptEdits' '--settings' 'C:\\h\\notify-settings\.json' \$vaPrompt/);
  assert.doesNotMatch(notifierScript('C:\\p', 'C:\\s', undefined), /--permission-mode/);
});

test('notifier settings allow sending and reading the helper folder without asking', () => {
  const settings = JSON.parse(notifySettings('C:\\h'));
  assert.deepEqual(settings.permissions.allow, ['SendMessage', 'ListAgents', 'Read']);
  assert.deepEqual(settings.permissions.additionalDirectories, ['C:\\h']);
});
