// Throwaway: open a Windows Terminal tab running claude with given args and a prompt file, env stripped.
// usage: node open-tab.ts <window> <title> <cwd> <promptFile> -- <claude args...>
import { spawn } from 'node:child_process';
const [window, title, cwd, promptFile, sep, ...args] = process.argv.slice(2);
if (sep !== '--') throw new Error('usage');
const q = (t: string) => `'${t.replace(/['‘’‚‛]/g, '$&$&')}'`;
const script = [
  `Get-ChildItem env: | Where-Object { $_.Name -eq 'CLAUDECODE' -or $_.Name -eq 'CLAUDE_PID' -or ($_.Name -like 'CLAUDE_CODE_*' -and $_.Name -ne 'CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS') } | ForEach-Object { Remove-Item -LiteralPath "env:$($_.Name)" }`,
  `Set-Location -LiteralPath ${q(cwd)}`,
  `$vaPrompt = [IO.File]::ReadAllText(${q(promptFile)})`,
  `& claude ${args.map(q).join(' ')} $vaPrompt`,
  `Write-Host "claude exited $LASTEXITCODE"; Start-Sleep 5`,
].join('\n');
const enc = Buffer.from(script, 'utf16le').toString('base64');
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE$|CLAUDE_CODE_|CLAUDE_PID$)/.test(k) || k === 'CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS'));
const wtArgs = (title === '-' ? ['-w', window, 'new-tab', '-d', cwd] : ['-w', window, 'new-tab', '--title', title, '-d', cwd]).map((a) => a.replace(/;/g, '\;'));
const child = spawn('wt.exe', [...wtArgs, 'pwsh', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { detached: true, stdio: 'ignore', env });
child.once('spawn', () => { child.unref(); console.log('spawned'); });
child.once('error', (e) => { console.error(e); process.exitCode = 1; });
