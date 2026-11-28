# visible-agents — design

Date: 2026-11-28
Status: approved by the user, ready for an implementation plan.
Background research: `BRIEF.md` in the project folder (Claude Code 2.1.332, Windows 11).

## Goal

Every time Claude Code would start a hidden helper (the `Agent` tool, also called a subagent), start a
real, visible Claude Code session instead, in its own Windows Terminal tab, which the user can watch
live and type into, and which the starting session can message. This applies to all helpers, including
the many that workflow commands such as `/orchestrator-supaconductor:go` and `:implement` start, and to
helpers started by other helpers.

## Decisions

| Question | Decision |
|---|---|
| Does the starting session wait for the helper's answer? | Same as today: wait when the original request would have waited; return at once when it was a background request, and deliver the answer later as a message. |
| Permissions in helper tabs | Copy the starting session's permission mode. |
| Layout | One Windows Terminal window per top-level session; each helper is a tab in it, titled with its task. Tabs stay open after answering and close themselves after 10 minutes without typing. |
| No screen available (Agent SDK runs such as second-opinion's deeper jobs, `-p` runs) | Step aside: the hidden helper runs exactly as today. |
| Helpers started by helpers | Also get tabs, in the top-level session's window. No cap on the number of tabs. |
| Where the code lives | Its own plugin and GitHub repo, installed from the user's plugin marketplace with a one-line installer. Tab-opening and Terminal-setup code is copied from `C:\dev\multi-manager`, not shared. |
| Name | `visible-agents`. Repo visibility (public or private) to be confirmed before creating it on GitHub. |
| Approach | A "gatekeeper" hook that intercepts each helper start (approach A), with a replacement "visible helper" tool (approach B) as a backup, used only if proving test 1 shows that gatekeepers cannot run side by side. |

Rejected: delivering every answer only by message (breaks workflows that need the answer before
moving on); switching off hidden helpers and offering only a replacement tool (every plugin would be
refused once and must retry); built-in agent teams (on Windows Terminal they stay inside the lead's
window).

## Language and tools

Same as multi-manager: TypeScript run directly by Node 25+, ES modules, `tsc` type checking, ESLint,
and Node's built-in test runner, wired into a single `npm run check`.

## Parts

1. **Gatekeeper** — a `PreToolUse` hook with matcher `Agent`. It decides whether there is a screen. If
   there is none, or anything goes wrong, it exits without a decision so the hidden helper runs as
   today. Otherwise it hands off to the launcher and then denies the hidden helper with a reason that
   carries the result (see "Flow").
2. **Launcher** — opens a Windows Terminal tab (`wt.exe -w <window name> new-tab --title <task> ...`)
   running `claude` with a session name, the original helper type (`--agent`), model (`--model`) and the
   starting session's permission mode. The window name is derived from the top-level session, so nested
   helpers land in the same window. Helper sessions must be able to receive cross-session messages.
3. **Answer catcher** — extra settings passed to each helper session add an end-of-turn (`Stop`) hook
   that saves the helper's first finished reply to a results folder (one file per helper). For
   background requests it also sends that reply to the starting session as a cross-session message.
4. **Idle closer** — after the first reply, a timer closes the helper's tab after 10 minutes with no
   typing. Each new prompt typed into the tab restarts the timer.
5. **Installer** — plugin manifest and hooks for the user's marketplace, a Windows Terminal profile
   installer, and a one-line install command, adapted from multi-manager.

## Flow

1. Claude asks for a helper. The gatekeeper checks for a screen and gives the helper a short unique
   name built from its task (for example `review-login-3f2a`).
2. The launcher opens the tab. The helper receives the original instructions plus one added line
   telling it that its first reply is its answer back to the session that started it.
3. The gatekeeper denies the hidden helper and either:
   - **waits**: watches the results folder until the helper's answer file appears, then denies with a
     reason that says: "This helper ran in a visible tab named X. Its answer is below. Use it as the
     result; do not start it again." followed by the answer; or
   - **returns at once** (background requests): "Helper X started in a visible tab named X; its answer
     will arrive as a message."
4. The user can watch and type into the tab at any time. After the first answer, anything further the
   helper says stays in its tab; the starting session can message it by name for follow-ups.
5. Ten minutes after the answer with no typing, the tab closes. Claude Code keeps the session record.

## When things go wrong

The rule: never leave the starting session stuck.

- **Tab will not open** (Windows Terminal missing or erroring): fall back to the hidden helper and show
  a one-line warning in the starting session.
- **Gatekeeper fails** for any other reason: fall back to the hidden helper and write the error to a
  log.
- **Helper takes too long**: the gatekeeper waits up to 60 minutes (the hook's time limit must be set
  above this), then tells Claude the helper is still working in its tab and its answer will arrive as
  a message; the answer catcher then sends it when ready.
- **Helper crashes or its tab is closed before it answers**: the gatekeeper notices the session ended
  and tells Claude "helper X closed without answering", so Claude can retry or move on.
- **Helper waiting on a permission question**: its tab title is changed to start with "NEEDS YOU".
- **Screen detection guesses wrong**: every gatekeeper decision is written to a log with the reason.

## Testing

**Proving tests, before building the full system** (small throwaway checks):

1. Do several gatekeepers run side by side when Claude starts 5 helpers in one go, or one after
   another? If one after another, add backup approach B for multi-helper bursts.
2. Does Claude accept a denial that carries the answer, or does it start the helper again?
3. Which hook input tells a waiting request from a background one (in the user's setup, helpers run in
   the background by default).
4. Screen detection: a logging gatekeeper plus a real second-opinion deep job, confirming that Agent SDK
   runs are left alone. Also confirm the 60-minute hook time limit is allowed.

**Automatic tests** (in `npm run check`): screen/no-screen decision, building the tab-opening command,
answer-file watching and the wait limit, the idle-closer timer, and crash detection. Tab opening is
faked so tests do not open windows.

**Hand-run click-through test** at the end: run `/orchestrator-supaconductor:go` on a small task and
confirm every helper appears as a tab, answers come back, the workflow finishes, and idle tabs close
after 10 minutes.

## Open items for the plan

- Exact screen-detection signals (for example the entry-point environment variable Claude Code sets,
  whether input is a terminal, `-p` mode). Unverified until proving test 4.
- How the idle closer ends the session (closing the tab versus stopping the `claude` process).
- How helper sessions are allowed to receive messages under normal permission modes (multi-manager
  used skip-permissions because messages were otherwise held for approval).
