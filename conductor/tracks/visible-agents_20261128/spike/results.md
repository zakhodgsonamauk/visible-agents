# Proving test results (2026-11-28, Claude Code 2.1.332, Windows 11, Node 25.5.0)

Logs: `log-*.jsonl` in this folder (gitignored). Test sessions ran in `C:\dev\va-scratch` with the caller's
`CLAUDE*` variables removed. Scripted runs used `claude -p`; tab runs used `open-tab.ts` (a cut-down copy of the
planned tab script: strip variables, `pwsh -EncodedCommand`, prompt read from a file).

Mapping to the spec's numbering: spec "proving test N" = plan task T1.(N+1).

## T1.2 Several gatekeepers side by side — PASS

`settings-s2.json` (hook sleeps 20 s, `SPIKE_SLEEP_MS` passed through the `--settings` `env` block). Claude
started 5 helpers in one message. Logged start / end:

```
22:27:54.152 → 22:28:14.167   (20.0 s)
22:27:54.602 → 22:28:14.616
22:27:55.034 → 22:28:15.046
22:27:55.459 → 22:28:15.465
22:27:55.865 → 22:28:15.867
```

All five started within 1.7 s and each slept the full 20 s, so the env value reached the hook and the hooks
ran side by side. Whole run took 33 s, not 100+. **Decision: no backup tool. Skip T6.1.**
Also proves `--settings` `env` values reach hooks (the log path itself came from it).

## T1.3 Answer carried in a denial — PASS

- Waiting helper, `answerReason` wording: Claude reported "sum is 42", noted it ran as a visible tab, and did not
  call `Agent` again (1 PreToolUse line).
- Background helper, `startedReason` wording: Claude said the helper opened as a visible tab and its answer had
  not arrived yet; no retry.
- 30 378-character reason (30 000-character answer with start and end markers): arrived intact, Claude reported
  `END-MARKER-ZEBRA` and an unbroken row count. **No truncation; no file fallback needed.**
- Burst of 5 denials in auto mode: no pause or block. (Claude distrusted the five identical fake answers and
  worked the sums out itself — an artifact of the fake, not of real use where each answer differs.)

**Decision: keep the wording in `src/reasons.ts` as planned.**

## T1.4 Hook input fields — confirmed

PreToolUse top-level keys: `session_id, transcript_path, cwd, prompt_id, permission_mode, effort,
hook_event_name, tool_name, tool_input, tool_use_id`.
`tool_input`: `description, prompt, subagent_type, model, run_in_background` (`run_in_background: false` on a
normal call, `true` when Claude asks for a background helper).
Stop keys: `session_id, transcript_path, cwd, prompt_id, permission_mode, effort, hook_event_name,
stop_hook_active, last_assistant_message, background_tasks, session_crons`.

**Decision: `isBackground` = `run_in_background === true`; `permission_mode` is top level; Stop has
`last_assistant_message` (transcript fallback kept for safety).** `team_name` not tested (no team spawned); kept
as an assumption.

## T1.5 Screen detection and long waits — PARTLY DONE

- Interactive session (this one, and every tab): `CLAUDE_CODE_ENTRYPOINT=cli`, `CLAUDE_CODE_SESSION_ATTENDED=1`.
- `claude -p`: `CLAUDE_CODE_ENTRYPOINT=sdk-cli`, `CLAUDE_CODE_SESSION_ATTENDED=0`.
- Agent SDK run (second-opinion deep job): **NOT RUN** — needs the user's OK to add a logging hook to
  `~/.claude/settings.json`. Parked.

**Decision: a screen needs `CLAUDE_CODE_ENTRYPOINT=cli` AND `CLAUDE_CODE_SESSION_ATTENDED` not `0`.**

Hook time limit above 10 minutes: see "Time limit" below.

## T1.6 Messaging the starting session — PASS, with a naming finding

- A tab with `permissions.allow: ["SendMessage","ListAgents"]` registers for messaging (ListAgents shows
  "This session is spike-s6 [ad92e8]").
- An unnamed interactive session shows up under an automatic name derived from its folder (`va-scratch-10`,
  `nameSource: "derived"`). A helper sent it a message in **default mode with no approval prompt**; it was woken
  while idle and replied. The delivery receipt says messages are held "usually [when] a different permission
  mode" — helpers copy the starting session's mode, so they match.
- The `[ad92e8]`-style tag is **not** the session id, and the helper cannot know the automatic name. But Claude
  Code writes `~/.claude/sessions/<pid>.json` for every running session with `sessionId` and current `name`.
  **Decision: look up the starting session's current name by session id in those files, at delivery time.**
- This development session itself has no such file and no normal conversation record (it was started in a
  special way); it does not appear in ListAgents. **Decision: if the starting session has no session file, a
  background request is handled as a waiting one (the answer comes back in the denial).**

## T1.7 "NEEDS YOU" tab title — DROPPED

Writing an OSC title sequence to `\\.\CONOUT$` from a hook had no visible effect: Claude Code keeps setting the
tab title itself to a status symbol plus the session name (seen: `✳ title-two` when idle, `◐ mm-front-desk-dev`
for another session). Session files also carry `status` (`idle`, `busy`, `waiting`). **Decision: skip T5.1. Keep
`bellStyle: ["window","taskbar"]` in the profile; rely on Claude Code's own title symbol.** (The symbol shown
while waiting on a permission prompt was not observed.)

## T1.8 Passing the task and flags — PASS with notes

- 20 031-character prompt with newlines, `"`, `'`, `;`, `$`, backticks, `ünïcode`, `‘curly’`, `%PATH%`, `& | > <`:
  first and last lines arrived exactly. **Prompt via file into `$vaPrompt` works.** Windows' 32 767-character
  command-line limit still applies, so prompts over 25 000 characters use the pointer fallback.
- `--agent orchestrator-supaconductor:loop-plan-evaluator`: accepted, role applied.
- `--agent Explore`, `--agent general-purpose`, `--agent claude`: no error, run as plain Claude (built-ins are not
  `--agent` names). **Decision: pass `--agent` only for non-built-in types; built-ins `general-purpose`,
  `claude`, `Explore`, `Plan` run plain Claude. Explore's read-only behaviour is not preserved (documented).**
- `--resume <id> --fork-session`: works for a finished session and for a **live** normal session (the copy knew
  a codeword from the live tab). Fails with "No conversation found" when the session has no conversation record
  (this development session). **Decision: fork only when `transcript_path` exists; otherwise a plain helper.**
- `--permission-mode` accepted all of: `default, acceptEdits, plan, auto, bypassPermissions, dontAsk`.
- Hooks in a `--settings` file run inside the tab (all tab logs came from them).

## T1.9 Detached watcher outlives the hook — PASS

A `Stop` hook started a detached `node` that wrote a file 60 s later; `claude -p` ended at 22:33:57, the file
appeared at 22:34:56. **Decision: keep the detached idle watcher.**

## Time limit (plan review fix 3)

`settings-t650.json` / `settings-t1900.json`: hook `timeout: 3700`, sleep 650 s and 1 900 s.

Result so far (reported by the coordinator): the 650 s hook ran its full 650 s, so a hook time limit above
10 minutes is honoured. The 1 900 s (31-minute) run was still going when Phase 3 started; no cap seen yet.
**Decision: keep `DEFAULT_LIMITS.limitMs` at 60 minutes.** If the 1 900 s run turns out to be cut short, set it
to the cap minus 2 minutes (and the `60 minutes` gatekeeper test with it).
