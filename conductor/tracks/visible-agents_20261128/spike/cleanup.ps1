# Throwaway: stop every test Claude session, helper watcher and leftover helper tab script from the proving and end-to-end tests.
$pattern = [regex]::Escape('visible-agents\helpers') + '|' + [regex]::Escape('visible-agents_20261128') + '|' + [regex]::Escape('visible-agents/conductor')
Get-CimInstance Win32_Process -Filter "Name='claude.exe'" | Where-Object { $_.CommandLine -match $pattern } | ForEach-Object {
  Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; "stopped claude $($_.ProcessId)"
}
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'idle-watcher|guard\.ts' } | ForEach-Object {
  Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; "stopped watcher $($_.ProcessId)"
}
Get-CimInstance Win32_Process -Filter "Name='pwsh.exe'" | Where-Object { $_.CommandLine -match '-EncodedCommand\s+"?([A-Za-z0-9+/=]+)' } | ForEach-Object {
  $script = [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String($Matches[1]))
  if ($script -match 'visible-agents helper|vaPrompt') { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; "stopped tab $($_.ProcessId)" }
}
