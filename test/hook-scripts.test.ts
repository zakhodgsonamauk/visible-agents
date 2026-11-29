// Runs the real hook scripts as child processes, only in situations where they must do nothing (no tab opens).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { helperFiles, logPath } from '../src/paths.ts';
import { writeFileMkdir } from '../src/real-deps.ts';

const scripts = join(import.meta.dirname, '..', 'scripts');

/** No screen (as in `claude -p`), no helper identity, and every file kept in a temp folder. */
function quietEnv(): NodeJS.ProcessEnv {
  const temp = mkdtempSync(join(tmpdir(), 'va-'));
  const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'sdk-cli', CLAUDE_CODE_SESSION_ATTENDED: '0', LOCALAPPDATA: temp, CLAUDE_CONFIG_DIR: temp };
  for (const key of Object.keys(env)) if (key.startsWith('VA_')) delete env[key];
  return env;
}

function run(script: string, input: string, env: NodeJS.ProcessEnv) {
  return spawnSync(process.execPath, [join(scripts, script)], { input, env, encoding: 'utf8', timeout: 30_000 });
}

const agentCall = JSON.stringify({
  session_id: 's-1', transcript_path: 'C:\\t.jsonl', cwd: 'C:\\proj', permission_mode: 'default',
  hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { prompt: 'Say hi', description: 'Say hi' },
});

test('gatekeeper hook: a call that is not Agent prints nothing and exits 0', () => {
  const result = run('gatekeeper-hook.ts', JSON.stringify({ session_id: 's-1', cwd: 'C:\\proj', tool_name: 'Bash', tool_input: { command: 'ls' } }), quietEnv());
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
});

test('gatekeeper hook: an Agent call with no screen prints nothing, exits 0 and logs why', () => {
  const env = quietEnv();
  const result = run('gatekeeper-hook.ts', agentCall, env);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  const entry = JSON.parse(readFileSync(logPath(env), 'utf8').trim().split('\n').at(-1) ?? '');
  assert.equal(entry.decision, 'step-aside');
});

const stopInput = JSON.stringify({ session_id: 's-1', hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'Done.' });

test('catcher hook: outside a helper (no VA_HELPER_ID) prints nothing and exits 0', () => {
  const result = run('catcher-hook.ts', stopInput, quietEnv());
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
});

test('catcher hook: a screenless run inside a helper prints nothing, exits 0 and writes no answer', () => {
  const env = { ...quietEnv(), VA_HELPER_ID: 'h-1' };
  const result = run('catcher-hook.ts', stopInput, env);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(existsSync(helperFiles(env, 'h-1').answer), false);
});

test('activity hook: outside a helper prints nothing and exits 0', () => {
  const result = run('activity-hook.ts', JSON.stringify({ session_id: 's-1', hook_event_name: 'UserPromptSubmit', prompt: 'hi' }), quietEnv());
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
});

test('guard: no helper id given exits 0 at once', () => {
  const result = run('guard.ts', '', quietEnv());
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
});

test('guard: a helper that ended without an answer is marked closed; with no session name nothing is sent', () => {
  const env = quietEnv();
  const files = helperFiles(env, 'h-1');
  writeFileMkdir(files.exit, '{"code":1}');
  const result = spawnSync(process.execPath, [join(scripts, 'guard.ts'), 'h-1', 'no-such-session', tmpdir(), 'default'], { env, encoding: 'utf8', timeout: 60_000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(files.closed), true);
  assert.equal(existsSync(files.guardPid), false, 'the guard removes its pid file when it ends');
  const decisions = readFileSync(logPath(env), 'utf8').trim().split('\n').map((line) => JSON.parse(line).decision);
  // The name lookup is tried 3 times, 5 s apart (evaluation R2-N5).
  assert.deepEqual(decisions, ['guard-started', 'guard-closed', 'guard-no-parent-name', 'guard-no-parent-name', 'guard-no-parent-name', 'guard-exit-reported-closed']);
});

test('idle watcher: no helper id given exits 0 at once', () => {
  const result = run('idle-watcher.ts', '', quietEnv());
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
});
