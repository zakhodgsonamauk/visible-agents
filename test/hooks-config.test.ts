import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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
