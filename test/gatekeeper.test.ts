import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { runGatekeeper, type GatekeeperDeps, type GuardStart, type LogEntry } from '../src/gatekeeper.ts';
import { helperFiles } from '../src/paths.ts';
import { WT_PROFILE, type Command } from '../src/tab.ts';

function input(toolOver: Record<string, unknown> = {}): string {
  return JSON.stringify({
    session_id: 'b19329fd-cedb-4440', transcript_path: 'C:\\t.jsonl', cwd: 'C:\\proj', permission_mode: 'auto',
    hook_event_name: 'PreToolUse', tool_name: 'Agent',
    tool_input: { prompt: 'Check the login page', description: 'Check login', subagent_type: 'Explore', run_in_background: false, ...toolOver },
  });
}

const scriptsDir = join('C:\\plugins', 'visible-agents', 'scripts');

function fakeDeps(over: Partial<GatekeeperDeps> = {}) {
  const written = new Map<string, string>();
  const opened: Command[] = [];
  const logs: LogEntry[] = [];
  let waited = 0;
  let startWaits = 0;
  let pruned = 0;
  const guards: GuardStart[] = [];
  const deps: GatekeeperDeps = {
    env: { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'cli' },
    platform: 'win32',
    wtPath: 'wt.exe',
    random: () => '3f2a',
    writeFile: (path, content) => { written.set(path, content); },
    openTab: async (command) => { opened.push(command); },
    waitFor: async () => { waited++; return { kind: 'answer', text: 'All good.' }; },
    waitForStart: async () => { startWaits++; return 'started'; },
    startGuard: (guard) => { guards.push(guard); },
    log: (entry) => { logs.push(entry); },
    scriptsDir,
    // Only the starting session's conversation record exists; no helper folder is taken yet.
    fileExists: (path) => path === 'C:\\t.jsonl',
    readFile: () => null,
    sessionName: () => 'parent-name',
    profileReady: () => true,
    prune: () => { pruned++; },
    ...over,
  };
  return { deps, written, opened, logs, guards, waited: () => waited, startWaits: () => startWaits, pruned: () => pruned };
}

const files = helperFiles({ LOCALAPPDATA: 'C:\\L' }, 'check-login-3f2a');
const reasonOf = (output: unknown) =>
  (output as { hookSpecificOutput: { permissionDecisionReason: string } }).hookSpecificOutput.permissionDecisionReason;
/** The claude arguments are inside the base64 PowerShell script, the last wt argument. */
const scriptOf = (command: Command) => Buffer.from(command.args.at(-1) ?? '', 'base64').toString('utf16le');

test('no screen: steps aside and logs why', async () => {
  const f = fakeDeps({ env: { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'sdk-ts' } });
  assert.equal(await runGatekeeper(input(), f.deps), null);
  assert.equal(f.opened.length, 0);
  assert.equal(f.logs[0].decision, 'step-aside');
});

test('unreadable input and teammates: steps aside', async () => {
  const f = fakeDeps();
  assert.equal(await runGatekeeper('nope', f.deps), null);
  assert.equal(await runGatekeeper(input({ team_name: 'core' }), f.deps), null);
  assert.equal(f.opened.length, 0);
});

test('waiting request: opens a tab, writes the helper files, returns the answer as a denial', async () => {
  const f = fakeDeps();
  const output = await runGatekeeper(input(), f.deps);
  assert.equal((output as { hookSpecificOutput: { permissionDecision: string } }).hookSpecificOutput.permissionDecision, 'deny');
  assert.match(reasonOf(output), /check-login-3f2a/);
  assert.ok(reasonOf(output).endsWith('All good.'));
  assert.equal(f.opened.length, 1);
  assert.deepEqual(f.opened[0].args.slice(0, 2), ['-w', 'va-b19329fd']);
  assert.equal(f.written.get(files.task), 'Check the login page');
  assert.equal(f.written.get(files.prompt), 'Check the login page');
  assert.ok(f.written.has(files.settings));
  assert.ok(f.written.has(files.rule));
  assert.equal(f.written.has(files.deliver), false);
  assert.equal(f.pruned(), 1);
});

test('settings file runs the catcher from the plugin scripts folder and lets the helper read its folder', async () => {
  const f = fakeDeps();
  await runGatekeeper(input(), f.deps);
  const settings = JSON.parse(f.written.get(files.settings) ?? '');
  assert.equal(settings.hooks.Stop[0].hooks[0].args[0], join(scriptsDir, 'catcher-hook.ts'));
  assert.deepEqual(settings.env, { VA_HELPER_ID: 'check-login-3f2a', VA_ROOT: 'b19329fd-cedb-4440', VA_PARENT_SESSION: 'b19329fd-cedb-4440' });
  assert.deepEqual(settings.permissions.additionalDirectories, [files.dir]);
});

test('a very long task goes in task.md and the prompt points at it', async () => {
  const f = fakeDeps();
  const long = 'x'.repeat(25_001);
  await runGatekeeper(input({ prompt: long }), f.deps);
  assert.equal(f.written.get(files.task), long);
  assert.ok((f.written.get(files.prompt) ?? '').includes(files.task));
});

test('background request: returns once the tab has started, and marks the answer for message delivery', async () => {
  const f = fakeDeps();
  const output = await runGatekeeper(input({ run_in_background: true }), f.deps);
  assert.match(reasonOf(output), /will arrive as a message/);
  assert.equal(f.waited(), 0);
  assert.equal(f.startWaits(), 1);
  assert.ok(f.written.has(files.deliver));
  assert.equal(f.written.has(files.cancelled), false);
  assert.equal(f.logs.at(-1)?.decision, 'started-background');
});

test('background request whose tab never starts: marks it cancelled and the hidden helper runs, with a warning', async () => {
  const f = fakeDeps({ waitForStart: async () => 'never-started' });
  const output = await runGatekeeper(input({ run_in_background: true }), f.deps);
  assert.deepEqual(output, { systemMessage: 'visible-agents: could not open a tab for this helper (the tab did not start within 30 seconds), so it runs hidden as usual.' });
  assert.ok(f.written.has(files.cancelled));
  assert.equal(f.logs.at(-1)?.decision, 'never-started');
});

test('background request: the start wait failing outright counts as never started', async () => {
  const f = fakeDeps({ waitForStart: async () => { throw new Error('EPERM'); } });
  const output = await runGatekeeper(input({ run_in_background: true }), f.deps);
  assert.match((output as { systemMessage: string }).systemMessage, /runs hidden as usual/);
  assert.ok(f.written.has(files.cancelled));
});

test('a tab whose pid appears just as it is cancelled has started after all (it checks cancelled first)', async () => {
  const late = (written: Map<string, string>) => (path: string) => path === files.wrapperPid && written.has(files.cancelled);
  const bg = fakeDeps({ waitForStart: async () => 'never-started' });
  bg.deps.fileExists = late(bg.written);
  assert.match(reasonOf(await runGatekeeper(input({ run_in_background: true }), bg.deps)), /will arrive as a message/);
  let waits = 0;
  const waiting = fakeDeps({ waitFor: async () => (++waits === 1 ? { kind: 'never-started' } : { kind: 'answer', text: 'Late but done.' }) });
  waiting.deps.fileExists = late(waiting.written);
  assert.ok(reasonOf(await runGatekeeper(input(), waiting.deps)).endsWith('Late but done.'));
});

test('background request from a session with no messaging name: waits and returns the answer', async () => {
  const f = fakeDeps({ sessionName: () => null });
  const output = await runGatekeeper(input({ run_in_background: true }), f.deps);
  assert.ok(reasonOf(output).endsWith('All good.'));
  assert.equal(f.waited(), 1);
  assert.equal(f.written.has(files.deliver), false);
  assert.ok(f.logs.some((entry) => entry.decision === 'background-as-waiting'));
});

test('nested helper opens in the top-level window', async () => {
  const f = fakeDeps({ env: { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'cli', VA_ROOT: 'aaaa1111-2222' } });
  await runGatekeeper(input(), f.deps);
  assert.deepEqual(f.opened[0].args.slice(0, 2), ['-w', 'va-aaaa1111']);
});

test('an empty VA_ROOT counts as unset: the starting session picks the window', async () => {
  const f = fakeDeps({ env: { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'cli', VA_ROOT: '' } });
  await runGatekeeper(input(), f.deps);
  assert.deepEqual(f.opened[0].args.slice(0, 2), ['-w', 'va-b19329fd']);
});

test('fork with a conversation record resumes it; without one runs plain', async () => {
  const withRecord = fakeDeps();
  await runGatekeeper(input({ subagent_type: 'fork' }), withRecord.deps);
  assert.match(scriptOf(withRecord.opened[0]), /'--fork-session'/);
  const without = fakeDeps({ fileExists: () => false });
  await runGatekeeper(input({ subagent_type: 'fork' }), without.deps);
  assert.doesNotMatch(scriptOf(without.opened[0]), /--fork-session|--resume/);
});

test('plugin loaded with --plugin-dir: helpers get the same flag', async () => {
  const f = fakeDeps({ pluginDir: 'C:\\dev\\visible-agents' });
  await runGatekeeper(input(), f.deps);
  assert.match(scriptOf(f.opened[0]), /'--plugin-dir' 'C:\\dev\\visible-agents'/);
});

test('Terminal profile only just installed: the tab opens without --profile', async () => {
  const ready = fakeDeps();
  await runGatekeeper(input(), ready.deps);
  assert.ok(ready.opened[0].args.includes(WT_PROFILE));
  const fresh = fakeDeps({ profileReady: () => false });
  await runGatekeeper(input(), fresh.deps);
  assert.equal(fresh.opened[0].args.includes('--profile'), false);
});

test('pruning old helper folders failing does not matter', async () => {
  const f = fakeDeps({ prune: () => { throw new Error('busy'); } });
  assert.ok(reasonOf(await runGatekeeper(input(), f.deps)).endsWith('All good.'));
});

test('logging failing after the tab opened still returns the answer', async () => {
  const f = fakeDeps({ log: () => { throw new Error('disk full'); } });
  assert.ok(reasonOf(await runGatekeeper(input(), f.deps)).endsWith('All good.'));
});

test('tab will not open: hidden helper runs, with a warning', async () => {
  const f = fakeDeps({ openTab: async () => { throw new Error('spawn wt.exe ENOENT'); } });
  const output = await runGatekeeper(input(), f.deps);
  assert.deepEqual(output, { systemMessage: 'visible-agents: could not open a tab for this helper (spawn wt.exe ENOENT), so it runs hidden as usual.' });
  assert.equal(f.logs.at(-1)?.decision, 'fallback');
});

test('tab never starts: marks it cancelled and the hidden helper runs, with a warning', async () => {
  const f = fakeDeps({ waitFor: async () => ({ kind: 'never-started' }) });
  const output = await runGatekeeper(input(), f.deps);
  assert.deepEqual(output, { systemMessage: 'visible-agents: could not open a tab for this helper (the tab did not start within 30 seconds), so it runs hidden as usual.' });
  assert.ok(f.written.has(files.cancelled));
});

test('timeout: tells Claude the answer comes by message and marks it for delivery', async () => {
  const f = fakeDeps({ waitFor: async () => ({ kind: 'timeout' }) });
  const output = await runGatekeeper(input(), f.deps);
  assert.match(reasonOf(output), /60 minutes/);
  assert.match(reasonOf(output), /will arrive as a message/);
  assert.ok(f.written.has(files.deliver));
});

test('timeout with no messaging name: says the answer stays in the tab', async () => {
  const f = fakeDeps({ waitFor: async () => ({ kind: 'timeout' }), sessionName: () => null });
  assert.match(reasonOf(await runGatekeeper(input(), f.deps)), /will stay in that tab/);
});

test('waiting failing outright: treated as a timeout, never as the hidden helper', async () => {
  const f = fakeDeps({ waitFor: async () => { throw new Error('EPERM'); } });
  const output = await runGatekeeper(input(), f.deps);
  assert.match(reasonOf(output), /still working/);
});

test('closed before answering: tells Claude', async () => {
  const f = fakeDeps({ waitFor: async () => ({ kind: 'closed' }) });
  assert.match(reasonOf(await runGatekeeper(input(), f.deps)), /closed before giving an answer/);
});

test("a background helper started by a helper is recorded as that helper's child", async () => {
  const f = fakeDeps({ env: { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'cli', VA_HELPER_ID: 'outer-1', VA_ROOT: 'aaaa1111-2222' } });
  await runGatekeeper(input({ run_in_background: true }), f.deps);
  const outer = helperFiles({ LOCALAPPDATA: 'C:\\L' }, 'outer-1');
  assert.ok(f.written.has(join(outer.children, 'check-login-3f2a')));
});

test('background helper that started: a guard watches it, with the starting session, folder and permission mode', async () => {
  const f = fakeDeps();
  await runGatekeeper(input({ run_in_background: true }), f.deps);
  assert.deepEqual(f.guards, [{ id: 'check-login-3f2a', parentSessionId: 'b19329fd-cedb-4440', cwd: 'C:\\proj', permissionMode: 'auto' }]);
});

test('no guard for a tab that never started, or for a waiting helper that answered', async () => {
  const never = fakeDeps({ waitForStart: async () => 'never-started' });
  await runGatekeeper(input({ run_in_background: true }), never.deps);
  const waited = fakeDeps();
  await runGatekeeper(input(), waited.deps);
  assert.deepEqual([...never.guards, ...waited.guards], []);
});

test('a waiting helper that passes the wait limit gets a guard: its answer now comes by message', async () => {
  const f = fakeDeps({ waitFor: async () => ({ kind: 'timeout' }) });
  await runGatekeeper(input(), f.deps);
  assert.equal(f.guards.length, 1);
});

test('the guard failing to start does not change the outcome', async () => {
  const f = fakeDeps({ startGuard: () => { throw new Error('spawn EACCES'); } });
  assert.match(reasonOf(await runGatekeeper(input({ run_in_background: true }), f.deps)), /will arrive as a message/);
});

test('a child is recorded only once its tab has started', async () => {
  const env = { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'cli', VA_HELPER_ID: 'outer-1' };
  const outer = helperFiles({ LOCALAPPDATA: 'C:\\L' }, 'outer-1');
  const neverStarted = fakeDeps({ env, waitForStart: async () => 'never-started' });
  await runGatekeeper(input({ run_in_background: true }), neverStarted.deps);
  assert.equal([...neverStarted.written.keys()].some((path) => path.startsWith(outer.children)), false);
  const failed = fakeDeps({ env, openTab: async () => { throw new Error('spawn wt.exe ENOENT'); } });
  await runGatekeeper(input({ run_in_background: true }), failed.deps);
  assert.equal([...failed.written.keys()].some((path) => path.startsWith(outer.children)), false);
});

test('a waiting helper started by a helper that passes the wait limit becomes its child (its answer comes by message)', async () => {
  const f = fakeDeps({ env: { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'cli', VA_HELPER_ID: 'outer-1' }, waitFor: async () => ({ kind: 'timeout' }) });
  await runGatekeeper(input(), f.deps);
  assert.ok(f.written.has(join(helperFiles({ LOCALAPPDATA: 'C:\\L' }, 'outer-1').children, 'check-login-3f2a')));
});

test('an answer saved just as the wait limit passes is returned, and marked delivered so it is not sent again', async () => {
  const f = fakeDeps({ waitFor: async () => ({ kind: 'timeout' }), readFile: (path) => (path === files.answer ? 'Just made it.' : null) });
  const output = await runGatekeeper(input(), f.deps);
  assert.ok(reasonOf(output).endsWith('Just made it.'));
  assert.ok(f.written.has(files.deliver));
  assert.ok(f.written.has(files.delivered));
});

test('a waiting helper started by a helper is not recorded as a child', async () => {
  const f = fakeDeps({ env: { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'cli', VA_HELPER_ID: 'outer-1' } });
  await runGatekeeper(input(), f.deps);
  const outer = helperFiles({ LOCALAPPDATA: 'C:\\L' }, 'outer-1');
  assert.equal([...f.written.keys()].some((path) => path.startsWith(outer.children)), false);
});

test('a helper id whose folder already exists is not reused: a new one is picked', async () => {
  const tails = ['3f2a', '3f2a', '9c1d'];
  const taken = helperFiles({ LOCALAPPDATA: 'C:\\L' }, 'check-login-3f2a').dir;
  const f = fakeDeps({ random: () => tails.shift() ?? 'zzzz', fileExists: (path) => path === taken });
  const output = await runGatekeeper(input(), f.deps);
  assert.match(reasonOf(output), /check-login-9c1d/);
  assert.ok(f.written.has(helperFiles({ LOCALAPPDATA: 'C:\\L' }, 'check-login-9c1d').task));
  assert.equal([...f.written.keys()].some((path) => path.startsWith(taken)), false);
});

test('no free helper id after 8 tries: hidden helper runs, with a warning', async () => {
  const f = fakeDeps({ fileExists: (path) => path.includes('check-login-') });
  const output = await runGatekeeper(input(), f.deps);
  assert.match((output as { systemMessage: string }).systemMessage, /could not open a tab .*unused helper name/);
  assert.equal(f.opened.length, 0);
});

test('waiting request: a pending reply (background job still running) is saved as the answer and returned with a note (evaluation B1)', async () => {
  const f = fakeDeps({ waitFor: async () => ({ kind: 'answer', text: 'Server is up.', pending: true }) });
  const reason = reasonOf(await runGatekeeper(input(), f.deps));
  assert.equal(f.written.get(files.answer), 'Server is up.', 'a later Stop must not save another answer');
  assert.match(reason, /background job/);
  assert.ok(reason.endsWith('Server is up.'));
  const plain = fakeDeps();
  assert.doesNotMatch(reasonOf(await runGatekeeper(input(), plain.deps)), /background job/);
  assert.equal(plain.written.has(files.answer), false);
});
