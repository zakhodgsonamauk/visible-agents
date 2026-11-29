import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { HELPER_RULE, helperSettings, PROMPT_POINTER_LIMIT, promptText } from '../src/setup.ts';

const scriptsDir = join('C:\\plugins', 'visible-agents', 'scripts');
const helperDir = join('C:\\L', 'visible-agents', 'helpers', 'x-3f2a');
const settings = JSON.parse(helperSettings({ id: 'x-3f2a', root: 'root-id', parentSessionId: 'parent-id', scriptsDir, helperDir }));

test('helper settings carry its identity and allow messaging', () => {
  assert.deepEqual(settings.env, { VA_HELPER_ID: 'x-3f2a', VA_ROOT: 'root-id', VA_PARENT_SESSION: 'parent-id' });
  assert.deepEqual(settings.permissions.allow, ['SendMessage', 'ListAgents']);
});

test('helper settings let the helper read its own folder (task.md) without asking', () => {
  assert.deepEqual(settings.permissions.additionalDirectories, [helperDir]);
});

test('helper settings run the answer catcher at end of turn and the activity hook on each prompt', () => {
  const stop = settings.hooks.Stop[0].hooks[0];
  assert.equal(stop.type, 'command');
  assert.equal(stop.command, 'node');
  assert.equal(stop.args[0], join(scriptsDir, 'catcher-hook.ts'));
  assert.ok(stop.args[0].startsWith(scriptsDir));
  assert.ok(stop.args[0].endsWith('catcher-hook.ts'));
  assert.equal(stop.timeout, 15);
  const prompt = settings.hooks.UserPromptSubmit[0].hooks[0];
  assert.equal(prompt.args[0], join(scriptsDir, 'activity-hook.ts'));
  assert.equal(prompt.timeout, 5);
});

test('helper settings mark an answer delivered only after an actual SendMessage', () => {
  const group = settings.hooks.PostToolUse[0];
  assert.equal(group.matcher, 'SendMessage');
  assert.equal(group.hooks[0].args[0], join(scriptsDir, 'delivered-hook.ts'));
});

test('helper rule says the first reply is the answer', () => {
  assert.match(HELPER_RULE, /first finished reply/);
  assert.match(HELPER_RULE, /stop background shells and monitors you started before your final reply/i, 'evaluation B1');
});

test('a task up to the limit is passed as is', () => {
  const task = 'x'.repeat(PROMPT_POINTER_LIMIT);
  assert.equal(PROMPT_POINTER_LIMIT, 25_000);
  assert.equal(promptText(task, 'C:\\h\\task.md'), task);
});

test('quotes and backslashes count twice, since the command line escapes them', () => {
  const quoted = '"'.repeat(PROMPT_POINTER_LIMIT / 2 + 1);
  assert.match(promptText(quoted, 'C:\\h\\task.md'), /task\.md/);
  const half = '\\'.repeat(PROMPT_POINTER_LIMIT / 2 - 1);
  assert.equal(promptText(half, 'C:\\h\\task.md'), half);
});

test('a longer task is passed as a pointer to the task file', () => {
  const text = promptText('x'.repeat(PROMPT_POINTER_LIMIT + 1), 'C:\\h\\task.md');
  assert.match(text, /C:\\h\\task\.md/);
  assert.ok(text.length < 200);
});
