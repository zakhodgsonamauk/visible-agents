# visible-agents

A Claude Code plugin for Windows. When Claude starts a helper (the `Agent` tool), the helper normally runs
hidden and you only see its final report. With this plugin, each helper opens as a real Claude Code session in
its own Windows Terminal tab instead. You can watch it work, type into it, and message it later. Its answer still
goes back to the session that started it, as if it had run hidden.

## Install

```
claude plugin marketplace add zakhodgsonamauk/visible-agents && claude plugin install visible-agents@visible-agents
```

You need:

- Windows with Windows Terminal (`wt.exe`)
- PowerShell 7 (`pwsh`) on your PATH
- Node 25 or newer on your PATH
- Claude Code (tested with 2.1.332)

The plugin sets up its own Windows Terminal profile the first time a helper opens.

To try it from a copy of this folder without installing it: `claude --plugin-dir C:\path\to\visible-agents`.

## What you will see

- **When Claude waits for a helper:** a new tab opens, named after the helper's job (for example
  `check-the-login-page-3f2a9c`). When the helper finishes its first reply, that reply goes back to Claude as the
  helper's result.
- **When Claude starts a helper in the background:** the tab opens and Claude carries on. When the helper
  finishes, it sends its answer to the starting session as a message.
- **Follow-up questions:** the helper keeps running after it answers. Type into its tab, or ask Claude to
  message the session by its tab name.
- **One window per session:** all helpers from one session open as tabs in the same Terminal window, including
  helpers started by other helpers.
- **Tidying up:** a finished tab closes by itself after 10 minutes with nothing typed into it and no new work.
  Closing a tab also ends anything the helper started.

## Switching it off

Add this to the `env` block of your Claude Code settings (for example `~/.claude/settings.json`):

```json
{ "env": { "VISIBLE_AGENTS": "off" } }
```

Helpers then run hidden as usual. To remove it completely: `claude plugin uninstall visible-agents`.

## Where things are kept

- Log of every decision: `%LOCALAPPDATA%\visible-agents\gatekeeper.log` (one line per decision: opened a tab,
  stepped aside and why, waited, fell back).
- Each helper's files (task, answer, settings): `%LOCALAPPDATA%\visible-agents\helpers\<tab name>`. Folders
  older than 7 days are deleted when the next helper starts.
- Terminal profile: `%LOCALAPPDATA%\Microsoft\Windows Terminal\Fragments\visible-agents\visible-agents.json`.

## When helpers still run hidden

The plugin steps aside, and the helper runs hidden exactly as before, when:

- nobody is watching a screen: `claude -p` runs and Agent SDK runs (detected with the
  `CLAUDE_CODE_ENTRYPOINT` and `CLAUDE_CODE_SESSION_ATTENDED` variables; an Agent SDK run has not been checked yet);
- you are not on Windows;
- the helper is an agent-team teammate (left to Claude Code's teams feature);
- the tab cannot be opened, or it does not start within 30 seconds. You get a one-line
  `visible-agents: ...` warning.

## Known limits

- **Windows Terminal only.** No other terminal is supported.
- **Built-in helper types run as plain Claude.** `Explore`, `Plan`, `general-purpose` and `claude` helpers open as
  ordinary Claude sessions. Explore's read-only limits are not kept. Helper types from plugins (for example
  `my-plugin:reviewer`) keep their role.
- **Model.** A helper started without a model uses your default model, not the starting session's.
- **Permission mode.** The helper uses the same permission mode as the starting session. Sending its answer as a
  message did not ask for approval when the modes matched. Claude Code may hold a message when the modes
  differ.
- **Background answers need a session file.** A background answer can be sent only when the starting session has
  a Claude Code session file (`~/.claude/sessions`). Normal terminal sessions have one. Without one, Claude waits
  for the answer instead of carrying on.
- **60-minute wait.** If a waiting helper takes longer than 60 minutes, Claude is told to carry on and the answer
  is sent as a message instead. If the helper finishes at the very moment the wait runs out, the answer may stay
  only in its tab. The hour relies on Claude Code honouring the hook's 3700-second limit: checked past 10
  minutes, the full hour not yet confirmed.
- **First helper after install.** Windows Terminal reads new profiles only when it restarts, so the first helpers
  may open with your default profile until you restart Terminal.
- **Tab title.** Claude Code sets the tab title (a status symbol plus the helper's name). There is no separate
  "needs you" marker. If a helper rings the terminal bell, its window and taskbar button flash.
- **Copying the conversation (fork).** A fork helper copies the conversation only when the starting session has
  a conversation record. Otherwise it starts as a plain helper.
- **Very long tasks.** Tasks over 25 000 characters are passed to the helper through a file, which it reads first.
