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
- **When Claude starts a helper in the background:** the tab opens, and once it is running Claude carries on.
  When the helper finishes, it sends its answer to the starting session as a message. In an interactive session,
  every helper runs this way.
- **When a background helper crashes or you close its tab before it answers:** a small watcher process
  notices and tells the starting session with a message: either the helper's answer, if it had one but had not
  sent it yet, or that the helper closed without answering. The message is sent by a short `claude -p` run on
  the haiku model. That costs one small model call, and only when a helper ends before delivering its answer.
  The run gets only three tools (SendMessage, ListAgents and Read), no MCP servers, and reads the message from a
  file it is told to treat as data, so text quoted in a helper's answer cannot make it do anything else.
- **Follow-up questions:** the helper keeps running after it answers. Type into its tab, or ask Claude to
  message the session by its tab name.
- **One window per session:** all helpers from one session open as tabs in the same Terminal window, including
  helpers started by other helpers.
- **Tidying up:** a finished tab closes by itself after 10 minutes with nothing typed into it and no new work.
  A tab still waiting for background helpers it started stays open. Closing a tab also ends anything the helper
  started.

## Switching it off

Add this to the `env` block of your Claude Code settings (for example `~/.claude/settings.json`):

```json
{ "env": { "VISIBLE_AGENTS": "off" } }
```

Helpers then run hidden as usual. To remove it completely: `claude plugin uninstall visible-agents`.

## Where things are kept

- Log of every decision: `%LOCALAPPDATA%\visible-agents\gatekeeper.log` (one line per decision: opened a tab,
  stepped aside and why, waited, fell back, and what the watcher and idle closer did). Above 1 MB it moves to
  `gatekeeper.log.1` and a new log starts.
- Each helper's files (task, answer, settings): `%LOCALAPPDATA%\visible-agents\helpers\<tab name>`. Folders
  older than 7 days are deleted when the next helper starts.
- Terminal profile: `%LOCALAPPDATA%\Microsoft\Windows Terminal\Fragments\visible-agents\visible-agents.json`.

## When helpers still run hidden

The plugin steps aside, and the helper runs hidden exactly as before, when:

- nobody is watching a screen: `claude -p` runs and Agent SDK runs (detected with the
  `CLAUDE_CODE_ENTRYPOINT` and `CLAUDE_CODE_SESSION_ATTENDED` variables; an Agent SDK run has not been checked yet);
- you are not on Windows;
- the helper is an agent-team teammate (left to Claude Code's teams feature);
- the tab cannot be opened, or it does not start within 30 seconds (for waiting and background helpers alike).
  You get a one-line `visible-agents: ...` warning.

## Known limits

- **Windows Terminal only.** No other terminal is supported.
- **Built-in helper types run as plain Claude.** `Explore`, `Plan`, `general-purpose` and `claude` helpers open as
  ordinary Claude sessions. Explore's read-only limits are not kept. Helper types from plugins (for example
  `my-plugin:reviewer`) keep their role.
- **Model.** A helper started without a model uses your default model, not the starting session's.
- **Permission mode.** The helper uses the same permission mode as the starting session. Sending its answer as a
  message did not ask for approval when the modes matched. Claude Code may hold a message when the modes
  differ. The watcher's notifier uses the starting session's mode for the same reason; its tool list, not the
  mode, is what limits it.
- **Background answers need a session file.** A background answer can be sent only when the starting session has
  a Claude Code session file (`~/.claude/sessions`). Normal terminal sessions have one. Without one, Claude waits
  for the answer instead of carrying on.
- **60-minute wait.** If a waiting helper takes longer than 60 minutes, Claude is told to carry on and the answer
  is sent as a message instead. If the helper finishes at the very moment the wait runs out, the answer may
  arrive twice (as the result and as a message), but it is not lost. The hour relies on Claude Code honouring
  the hook's 3700-second limit: checked past 10 minutes, the full hour not yet confirmed.
- **Reports of a closed helper.** The starting session must still have a session name for the watcher to reach
  it; otherwise the event is only logged. If you close a helper's tab while it is sending its answer, the answer
  can arrive twice. The watcher checks every 5 seconds, so a report can take about 15 seconds to arrive. It tries
  3 times, 5 seconds apart. A notifier run that exits without error counts as sent; that is not proof the message
  arrived. A report of a helper that closed includes Claude's exit code when it is known.
- **A follow-up sent as a message.** The idle closer counts a transcript write as activity, but a single tool call
  that runs for more than 10 minutes without writing, inside a follow-up that arrived as a message, can be ended
  by it.
- **Delivery asked late.** If the starting session has no messaging name at the moment the helper answers, the
  helper is asked to send its answer at its next turn end, or the watcher sends it when the tab ends.
- **Recycled process numbers.** Whether a helper's own helpers are still running is checked by process number
  only (a start-time check per helper could overrun the hook's time limit). If Windows gives a finished helper's
  number to another program, the parent keeps waiting until that program ends.
- **"Delivered" means a send was made.** A helper asked to send its answer counts as having delivered it once it
  calls SendMessage to the starting session (a send to any other session name does not count). If it never sends,
  the watcher sends the answer when the tab ends. The recipient field was taken from conversation records; if
  Claude Code reports it differently to hooks, any send counts, as before.
- **Background jobs left running.** A reply given while a helper's own background shell or monitor is still
  running is kept aside, because it is usually an interim one. If the helper then stays quiet for 5 minutes, or
  its tab ends first, that reply is handed back with a note that a background job was still running. A later,
  better reply given after that is not sent. A tab whose answer was handed back this way does not close by itself.
- **Helpers started by helpers.** A helper that started background helpers gives its answer only after theirs have
  been delivered or reported closed, and it has read and replied to each of those messages (found in its own
  conversation record by the sender's name). If its watcher was stopped (for example by a restart), a closed child
  stops counting as soon as its tab is gone. If a child's message never reaches it, its last reply is handed back
  after 5 quiet minutes, with a note.
- **A tab that starts at the exact moment of the 30-second cut-off** could, in a window of a few milliseconds,
  run as well as the hidden helper.
- **A task that starts with `-`** may be read by `claude` as an option. Not checked.
- **Node 25 and PowerShell 7 are required, not checked.** On an older Node, every helper start shows a hook error
  instead of a clear message; without `pwsh`, tabs do not start and helpers run hidden after 30 seconds.
- **First helper after install.** Windows Terminal reads new profiles only when it restarts, so the first helpers
  may open with your default profile until you restart Terminal.
- **Tab title.** Claude Code sets the tab title (a status symbol plus the helper's name). There is no separate
  "needs you" marker. If a helper rings the terminal bell, its window and taskbar button flash.
- **Copying the conversation (fork).** A fork helper copies the conversation only when the starting session has
  a conversation record. Otherwise it starts as a plain helper.
- **Very long tasks.** Tasks over about 25 000 characters (quotes and backslashes count twice) are passed to the
  helper through a file, which it reads first.

## Licence

MIT, with one added condition: if you publicly share this plugin or a version you changed, credit the original
author, Zak Hodgson, with a link to https://github.com/zakhodgsonamauk/visible-agents in your README or similar
documentation. See [LICENSE](LICENSE).
