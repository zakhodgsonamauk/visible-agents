import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { claudeArgs, escapeForWt, isCallerClaudeVar, psQuote, tabCommand, wrapperScript, WT_PROFILE } from '../src/tab.ts';
import { helperFiles } from '../src/paths.ts';
import type { AgentCall } from '../src/hook-input.ts';
import { notifierScript } from '../src/guard.ts';

/** Number of PowerShell syntax errors in a script (parsed, never run). */
function parseErrors(script: string): number {
  const check = `[Console]::InputEncoding = [Text.Encoding]::UTF8; $e = $null; [void][System.Management.Automation.Language.Parser]::ParseInput([Console]::In.ReadToEnd(), [ref]$null, [ref]$e); $e.Count`;
  return Number(execFileSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', check], { input: script, encoding: 'utf8', windowsHide: true }).trim());
}

const files = helperFiles({ LOCALAPPDATA: 'C:\\L' }, 'check-login-3f2a');
const call: AgentCall = {
  sessionId: 'b19329fd-cedb', transcriptPath: '', cwd: 'C:\\proj', permissionMode: 'auto', prompt: 'p',
  description: 'Check login', subagentType: 'orchestrator-supaconductor:loop-executor', model: 'sonnet',
  teamSpawn: false, background: false,
};

test('claude gets name, helper type, model, permission mode, settings and rule', () => {
  assert.deepEqual(claudeArgs(call, 'check-login-3f2a', files), [
    '-n', 'check-login-3f2a', '--agent', 'orchestrator-supaconductor:loop-executor', '--model', 'sonnet',
    '--permission-mode', 'auto', '--settings', files.settings, '--append-system-prompt-file', files.rule,
  ]);
});

test('built-in helper types run plain claude', () => {
  for (const subagentType of ['general-purpose', 'claude', 'Explore', 'Plan']) {
    const args = claudeArgs({ ...call, subagentType, model: undefined, permissionMode: undefined }, 'x', files);
    assert.deepEqual(args, ['-n', 'x', '--settings', files.settings, '--append-system-prompt-file', files.rule]);
  }
});

test('no helper type runs plain claude', () => {
  const args = claudeArgs({ ...call, subagentType: undefined }, 'x', files);
  assert.equal(args.includes('--agent'), false);
});

test('fork helper continues a copy of the starting conversation', () => {
  const args = claudeArgs({ ...call, subagentType: 'fork' }, 'x', files);
  assert.deepEqual(args.slice(0, 5), ['-n', 'x', '--resume', 'b19329fd-cedb', '--fork-session']);
  assert.equal(args.includes('--agent'), false);
});

test('plugin folder is passed on when the plugin was loaded with --plugin-dir', () => {
  const args = claudeArgs(call, 'x', files, 'C:\\dev\\visible-agents');
  const at = args.indexOf('--plugin-dir');
  assert.notEqual(at, -1);
  assert.equal(args[at + 1], 'C:\\dev\\visible-agents');
  assert.equal(claudeArgs(call, 'x', files).includes('--plugin-dir'), false);
});

test('PowerShell quoting doubles single quotes, curly ones too', () => {
  assert.equal(psQuote("it's"), "'it''s'");
  assert.equal(psQuote('it’s'), "'it’’s'");
});

test('semicolons are escaped for wt.exe', () => {
  assert.equal(escapeForWt('a;b'), 'a\\;b');
});

test('tab script records its pid, strips Claude variables, reads the task file and records the exit', () => {
  const script = wrapperScript('x', "C:\\o'brien", files, ['-n', 'x']);
  assert.match(script, /wrapper\.pid/);
  assert.match(script, /CLAUDE_CODE_\*/);
  assert.match(script, /VA_\*/);
  assert.match(script, /Set-Location -LiteralPath 'C:\\o''brien'/);
  assert.match(script, /ReadAllText\('.*prompt\.md'\)/);
  assert.match(script, /& claude '-n' 'x' \$vaPrompt/);
  assert.match(script, /exit\.json/);
});

test('tab script strips the same caller variables as launchEnv, hook variables included', () => {
  const script = wrapperScript('x', 'C:\\proj', files, ['-n', 'x']);
  for (const name of ['CLAUDECODE', 'CLAUDE_PID', 'CLAUDE_PLUGIN_ROOT', 'CLAUDE_PLUGIN_DATA', 'CLAUDE_PROJECT_DIR', 'CLAUDE_ENV_FILE']) {
    assert.ok(script.includes(`'${name}'`), name);
    assert.ok(isCallerClaudeVar(name), name);
  }
  assert.ok(isCallerClaudeVar('CLAUDE_CODE_ENTRYPOINT'));
  assert.equal(isCallerClaudeVar('CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS'), false);
  assert.equal(isCallerClaudeVar('CLAUDE_CONFIG_DIR'), false);
});

test('tab script with hostile values parses as PowerShell without errors', { skip: process.platform !== 'win32' }, () => {
  const hostile = "C:\\o'b ‘r’ ‚x‛ ;$env:X `y\" dir";
  const hostileFiles = helperFiles({ LOCALAPPDATA: hostile }, "id-'1");
  const script = wrapperScript("id-'1", hostile, hostileFiles, ['-n', "id-'1", '--model', 'a;b$c`d']);
  assert.equal(parseErrors(script), 0);
  assert.equal(parseErrors(notifierScript(`${hostileFiles.dir}\\p.md`, `${hostileFiles.dir}\\s.json`, "a'b")), 0);
  assert.ok(parseErrors("& claude 'unclosed") > 0, 'the check does find errors');
  assert.ok(parseErrors("& claude 'a’b'") > 0, 'curly quotes reach the parser intact (an unescaped one ends the string)');
});

test('tab script: a missing exit code counts as success only if claude ran successfully', () => {
  const script = wrapperScript('x', 'C:\\proj', files, ['-n', 'x']);
  const ran = script.indexOf('& claude');
  const ok = script.indexOf('$vaOk = $?');
  assert.ok(ok > ran, 'success captured right after claude');
  assert.ok(script.includes('$vaCode = if ($null -ne $LASTEXITCODE) { $LASTEXITCODE } elseif ($vaOk) { 0 } else { 1 }'));
});

test('tab script always exits successfully (real code goes to exit.json) so any Terminal profile closes the tab', () => {
  const script = wrapperScript('x', 'C:\\proj', files, ['-n', 'x']);
  assert.ok(script.trimEnd().endsWith('exit 0'));
  assert.equal(script.includes('exit $vaCode'), false);
});

test('tab script records its process start time next to its pid, so a recycled pid is told apart', () => {
  const script = wrapperScript('x', 'C:\\proj', files, ['-n', 'x']);
  assert.ok(script.includes(`[IO.File]::WriteAllText(${psQuote(files.wrapperPid)}, "$PID $((Get-Process -Id $PID).StartTime.ToFileTimeUtc())")`));
});

test('tab script exits at once when cancelled, before it records its pid', () => {
  const script = wrapperScript('x', 'C:\\proj', files, ['-n', 'x']);
  const cancelled = script.indexOf(`if (Test-Path -LiteralPath ${psQuote(files.cancelled)}) { exit 0 }`);
  assert.notEqual(cancelled, -1);
  assert.ok(cancelled < script.indexOf('wrapper.pid'));
});

test('tab script joins a kill-on-close Job before it runs claude', () => {
  const script = wrapperScript('x', 'C:\\proj', files, ['-n', 'x']);
  assert.match(script, /VaKillOnCloseJob/);
  assert.match(script, /visible-agents: /);
  assert.doesNotMatch(script, /MmKillOnCloseJob|multi-manager/);
  assert.ok(script.indexOf('[VaKillOnCloseJob]::Enable') < script.indexOf('& claude'));
  assert.ok(script.indexOf('[VaKillOnCloseJob]::Enable') > script.indexOf('wrapper.pid'));
});

test('tab script starts with its marker line', () => {
  assert.equal(wrapperScript('x', 'C:\\proj', files, []).split('\n', 1)[0], '# visible-agents helper x');
});

test('tab command opens a named tab in the named window with the encoded script', () => {
  const command = tabCommand('wt.exe', 'va-b19329fd', 'check;login', 'C:\\proj', 'echo hi', true);
  assert.equal(command.file, 'wt.exe');
  assert.deepEqual(command.args.slice(0, 10), [
    '-w', 'va-b19329fd', 'new-tab', '--profile', WT_PROFILE, '--title', 'check\\;login', '-d', 'C:\\proj', 'pwsh',
  ]);
  const encoded = command.args.at(-1) ?? '';
  assert.equal(Buffer.from(encoded, 'base64').toString('utf16le'), 'echo hi');
});

test('tab command leaves out the profile when it is not ready yet', () => {
  const command = tabCommand('wt.exe', 'va-b19329fd', 'x', 'C:\\proj', 'echo hi', false);
  assert.equal(command.args.includes('--profile'), false);
  assert.deepEqual(command.args.slice(0, 8), ['-w', 'va-b19329fd', 'new-tab', '--title', 'x', '-d', 'C:\\proj', 'pwsh']);
});
