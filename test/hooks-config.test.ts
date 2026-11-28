import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { helperSettings } from '../src/setup.ts';

const root = join(import.meta.dirname, '..');
const config = JSON.parse(readFileSync(join(root, 'hooks', 'hooks.json'), 'utf8'));

function scriptsFor(event: string): string[] {
  return (config.hooks[event] ?? []).flatMap((group: { hooks: { args: string[] }[] }) => group.hooks.map((hook) => hook.args[0]));
}

test('gatekeeper runs on Agent and Task with a time limit above the 60-minute wait', () => {
  const group = config.hooks.PreToolUse[0];
  assert.equal(group.matcher, 'Agent|Task');
  assert.equal(group.hooks[0].command, 'node');
  assert.deepEqual(scriptsFor('PreToolUse'), ['${CLAUDE_PLUGIN_ROOT}/scripts/gatekeeper-hook.ts']);
  assert.ok(group.hooks[0].timeout > 3600);
});

test('every hook script exists', () => {
  for (const event of Object.keys(config.hooks)) {
    for (const script of scriptsFor(event)) {
      assert.ok(existsSync(script.replace('${CLAUDE_PLUGIN_ROOT}', root)), script);
    }
  }
});

test('no Stop or UserPromptSubmit hooks in hooks.json: those live in each helper\'s own settings', () => {
  assert.deepEqual(Object.keys(config.hooks), ['PreToolUse']);
});

test('helper settings point at catcher-hook.ts and activity-hook.ts, which exist', () => {
  const scriptsDir = join(root, 'scripts');
  const settings = JSON.parse(helperSettings({ id: 'x-1', root: 'r', parentSessionId: 'p', scriptsDir, helperDir: join(root, 'h') }));
  const stop = settings.hooks.Stop[0].hooks[0].args[0];
  const prompt = settings.hooks.UserPromptSubmit[0].hooks[0].args[0];
  assert.equal(stop, join(scriptsDir, 'catcher-hook.ts'));
  assert.equal(prompt, join(scriptsDir, 'activity-hook.ts'));
  assert.ok(existsSync(stop), stop);
  assert.ok(existsSync(prompt), prompt);
  // The catcher starts this one.
  assert.ok(existsSync(join(scriptsDir, 'idle-watcher.ts')));
  // Every helper hook script exists, whatever event it is on.
  for (const groups of Object.values(settings.hooks) as { hooks: { args: string[] }[] }[][]) {
    for (const group of groups) for (const hook of group.hooks) assert.ok(existsSync(hook.args[0]), hook.args[0]);
  }
});
