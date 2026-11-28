import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAgentCall } from '../src/hook-input.ts';

const base = {
  session_id: 'b19329fd-cedb', transcript_path: 'C:\\t.jsonl', cwd: 'C:\\proj', permission_mode: 'auto',
  hook_event_name: 'PreToolUse', tool_name: 'Agent',
  tool_input: { prompt: 'Check the login page', description: 'Check login', subagent_type: 'Explore', model: 'sonnet', run_in_background: false },
};

test('missing background flag counts as background (interactive sessions send no flag and run every helper in the background)', () => {
  const { run_in_background: _dropped, ...withoutFlag } = base.tool_input;
  void _dropped;
  const call = parseAgentCall(JSON.stringify({ ...base, tool_input: withoutFlag }));
  assert.equal(call?.background, true);
});

test('reads an Agent call', () => {
  assert.deepEqual(parseAgentCall(JSON.stringify(base)), {
    sessionId: 'b19329fd-cedb', transcriptPath: 'C:\\t.jsonl', cwd: 'C:\\proj', permissionMode: 'auto',
    prompt: 'Check the login page', description: 'Check login', subagentType: 'Explore', model: 'sonnet',
    teamSpawn: false, background: false,
  });
});

test('old Task name is accepted', () => {
  assert.notEqual(parseAgentCall(JSON.stringify({ ...base, tool_name: 'Task' })), null);
});

test('background flag is read', () => {
  const call = parseAgentCall(JSON.stringify({ ...base, tool_input: { ...base.tool_input, run_in_background: true } }));
  assert.equal(call?.background, true);
});

test('teammate spawn is marked', () => {
  const call = parseAgentCall(JSON.stringify({ ...base, tool_input: { ...base.tool_input, team_name: 'core' } }));
  assert.equal(call?.teamSpawn, true);
});

test('other tools, broken JSON and missing prompt give null', () => {
  assert.equal(parseAgentCall(JSON.stringify({ ...base, tool_name: 'Bash' })), null);
  assert.equal(parseAgentCall('{not json'), null);
  assert.equal(parseAgentCall(JSON.stringify({ ...base, tool_input: { description: 'x' } })), null);
});

test('missing description falls back to "helper"', () => {
  const call = parseAgentCall(JSON.stringify({ ...base, tool_input: { prompt: 'p' } }));
  assert.equal(call?.description, 'helper');
  assert.equal(call?.subagentType, undefined);
});
