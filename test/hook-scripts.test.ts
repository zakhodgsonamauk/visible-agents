// Runs the real hook scripts as child processes, only in situations where they must do nothing (no tab opens).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { logPath } from '../src/paths.ts';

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
