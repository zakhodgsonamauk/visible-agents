import type { AgentCall } from './hook-input.ts';
import type { HelperFiles } from './paths.ts';

export interface Command {
  file: string;
  args: string[];
}

export const WT_PROFILE = 'Visible Agents';
export const PWSH_ARGS = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand'] as const;

/** Built-in helper types are not --agent names, so they run as plain Claude; anything else is passed as --agent (proving test T1.8). */
const BUILT_IN_TYPES = new Set(['general-purpose', 'claude', 'Explore', 'Plan']);

/** A PowerShell single-quoted literal. PowerShell also ends a string at curly single quotes, so those are doubled too. */
export function psQuote(text: string): string {
  return `'${text.replace(/['‘’‚‛]/g, '$&$&')}'`;
}

/** wt.exe treats an unescaped ';' as a separator between its own commands. */
export function escapeForWt(arg: string): string {
  return arg.replace(/;/g, '\\;');
}

/** pwsh -EncodedCommand takes base64 of UTF-16LE; survives spaces, brackets and wt's ';'. */
export function encodeCommand(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

/**
 * Arguments after `claude`. The task itself is added by the tab script from the prompt file.
 * `pluginDir` is set when this plugin was loaded with --plugin-dir, so nested helpers load it the same way.
 */
export function claudeArgs(call: AgentCall, id: string, files: HelperFiles, pluginDir?: string): string[] {
  const args = ['-n', id];
  if (call.subagentType === 'fork') args.push('--resume', call.sessionId, '--fork-session');
  else if (call.subagentType !== undefined && !BUILT_IN_TYPES.has(call.subagentType)) args.push('--agent', call.subagentType);
  if (call.model !== undefined) args.push('--model', call.model);
  if (call.permissionMode !== undefined) args.push('--permission-mode', call.permissionMode);
  if (pluginDir !== undefined) args.push('--plugin-dir', pluginDir);
  args.push('--settings', files.settings, '--append-system-prompt-file', files.rule);
  return args;
}

/** The caller's own Claude Code and hook variables, which must not reach a new session (evaluation N8). */
const CALLER_CLAUDE_VARS = ['CLAUDECODE', 'CLAUDE_PID', 'CLAUDE_PLUGIN_ROOT', 'CLAUDE_PLUGIN_DATA', 'CLAUDE_PROJECT_DIR', 'CLAUDE_ENV_FILE'];
const KEPT_CLAUDE_CODE_VAR = 'CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS';

/** A tab that inherits the caller's Claude Code variables never registers for messaging (multi-manager spike). */
export function isCallerClaudeVar(name: string): boolean {
  const upper = name.toUpperCase();
  return CALLER_CLAUDE_VARS.includes(upper) || (upper.startsWith('CLAUDE_CODE_') && upper !== KEPT_CLAUDE_CODE_VAR);
}

/** The same rule as isCallerClaudeVar, in PowerShell. VA_* go too: the helper's own settings file sets them again. */
const STRIP_ENV = `$vaStrip = @(${CALLER_CLAUDE_VARS.map(psQuote).join(', ')}); Get-ChildItem env: | Where-Object { $vaStrip -contains $_.Name -or ($_.Name -like 'CLAUDE_CODE_*' -and $_.Name -ne '${KEPT_CLAUDE_CODE_VAR}') -or $_.Name -like 'VA_*' } | ForEach-Object { Remove-Item -LiteralPath "env:$($_.Name)" }`;

/** C# for the kill-on-close Job (copied from multi-manager src/launch/wrapper.ts, no process cap). Returns "" on success, else why not. */
const JOB_TYPE = `
using System;
using System.Runtime.InteropServices;
public static class VaKillOnCloseJob {
  [StructLayout(LayoutKind.Sequential)] struct Basic { public long A; public long B; public uint Flags; public UIntPtr MinWs; public UIntPtr MaxWs; public uint ActiveProcessLimit; public UIntPtr Affinity; public uint Priority; public uint Scheduling; }
  [StructLayout(LayoutKind.Sequential)] struct Ext { public Basic B; public ulong R1, W1, O1, R2, W2, O2; public UIntPtr Pm, Jm, Ppm, Pjm; }
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObjectW(IntPtr a, string n);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr j, int c, ref Ext i, uint l);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  // Never closed: Windows closes it when this process ends, and that close kills every process in the Job.
  public static IntPtr Job = IntPtr.Zero;
  public static string Enable() {
    IntPtr job = CreateJobObjectW(IntPtr.Zero, null);
    if (job == IntPtr.Zero) return "CreateJobObject failed (" + Marshal.GetLastWin32Error() + ")";
    Ext info = new Ext();
    info.B.Flags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    if (!SetInformationJobObject(job, 9, ref info, (uint)Marshal.SizeOf(typeof(Ext))) || !AssignProcessToJobObject(job, GetCurrentProcess())) {
      int err = Marshal.GetLastWin32Error();
      CloseHandle(job);
      return "could not join a kill-on-close Job (" + err + ")";
    }
    Job = job;
    return "";
  }
}`;

/** Joins a kill-on-close Job, so anything the helper starts dies with its tab; on failure warns and carries on. */
export function jobSnippet(): string {
  return [
    `if (-not ('VaKillOnCloseJob' -as [type])) { Add-Type -TypeDefinition @'${JOB_TYPE}\n'@ }`,
    `$vaWhy = [VaKillOnCloseJob]::Enable()`,
    `if ($vaWhy) { Write-Warning "visible-agents: $vaWhy; processes this helper starts can outlive its tab" }`,
  ].join('\n');
}

/** The PowerShell script each helper tab runs. */
export function wrapperScript(id: string, cwd: string, files: HelperFiles, args: string[]): string {
  return [
    `# visible-agents helper ${id}`,
    `$ErrorActionPreference = 'Continue'`,
    // The gatekeeper gave up on this tab (it started too late) and the hidden helper runs instead.
    `if (Test-Path -LiteralPath ${psQuote(files.cancelled)}) { exit 0 }`,
    // Windows Terminal re-hosts the tab, so the gatekeeper never learns this pid: record it here. The start time
    // tells this process apart from a later one that reuses the pid (evaluation F5).
    `[IO.File]::WriteAllText(${psQuote(files.wrapperPid)}, "$PID $((Get-Process -Id $PID).StartTime.ToFileTimeUtc())")`,
    jobSnippet(),
    STRIP_ENV,
    `Set-Location -LiteralPath ${psQuote(cwd)}`,
    `$vaPrompt = [IO.File]::ReadAllText(${psQuote(files.prompt)})`,
    `& claude ${args.map(psQuote).join(' ')} $vaPrompt`,
    // A missing exit code counts as success only if claude ran successfully (evaluation N6).
    `$vaOk = $?`,
    `$vaCode = if ($null -ne $LASTEXITCODE) { $LASTEXITCODE } elseif ($vaOk) { 0 } else { 1 }`,
    `[IO.File]::WriteAllText(${psQuote(files.exit)}, (ConvertTo-Json -Compress @{ code = $vaCode }))`,
    // Always 0: the real code is in exit.json, and Terminal's default profile keeps a tab open after a non-zero exit
    // (it only learns the Visible Agents profile when it restarts).
    `exit 0`,
    '',
  ].join('\n');
}

/**
 * `useProfile` is false when the Terminal profile was only just installed: a running Terminal reads new profiles
 * on restart, and naming an unknown profile would fail (plan review N8).
 */
export function tabCommand(wtPath: string, window: string, title: string, cwd: string, script: string, useProfile: boolean): Command {
  const profile = useProfile ? ['--profile', WT_PROFILE] : [];
  const tab = ['-w', window, 'new-tab', ...profile, '--title', title, '-d', cwd].map(escapeForWt);
  return { file: wtPath, args: [...tab, 'pwsh', ...PWSH_ARGS, encodeCommand(script)] };
}
