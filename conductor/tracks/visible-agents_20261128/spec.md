# Spec: visible-agents

Source design (approved 2026-11-28): `conductor/designs/2026-11-28-visible-agents-design.md`.
Background research: `BRIEF.md`.

## Goal

Every time Claude Code would start a hidden helper (the `Agent` tool), a real Claude Code session opens
instead, in a Windows Terminal tab the user can watch and type into, and the starting session gets the
helper's answer back the same way it would have from a hidden helper.

## Requirements

1. **Intercept every helper start** in interactive terminal sessions, at every depth (helpers started by
   helpers included), with no limit on the number of tabs.
2. **Leave screenless runs alone**: Agent SDK runs (for example second-opinion's deeper jobs), `-p` runs,
   non-Windows platforms, and anything with `VISIBLE_AGENTS=off` get the normal hidden helper.
3. **Open a tab** in one Windows Terminal window per top-level session, titled with the helper's name,
   in the starting session's folder, running `claude` with the original helper type, model and the
   starting session's permission mode. A `fork` helper continues a copy of the starting conversation.
4. **Return the answer like today**: for a waiting request, the starting session receives the helper's
   first finished reply as the result; for a background request it returns at once and the answer
   arrives later as a cross-session message.
5. **Follow-ups**: the helper tab stays open and messageable by name after answering.
6. **Idle close**: once a helper has answered, its tab closes after 10 minutes with no new prompt typed
   into it.
7. **Never leave the starting session stuck**: tab will not open or the gatekeeper fails → hidden helper
   plus a one-line warning; helper still working after 60 minutes → Claude told the answer will come by
   message; helper crashes or tab closed before answering → Claude told so.
8. **"NEEDS YOU" marker** on a helper tab waiting on a permission question (only if proving test 6 finds
   a way; otherwise dropped and the user told).
9. **Log** every gatekeeper decision with its reason.
10. **Install** as a Claude Code plugin from a marketplace with a one-line install command; the Windows
    Terminal profile installs itself on first use.

## Acceptance criteria

- `npm run check` passes (type check, lint, tests, `claude plugin validate .`).
- Proving tests 1-8 recorded in `spike/results.md` with a decision for each.
- In an interactive session, asking for one waiting helper opens one tab and the starting session gets
  the helper's answer as the helper's result, without Claude starting the helper again.
- Five helpers started in one go open five tabs; the starting session gets all five answers.
- A helper that starts its own helper opens a second tab in the same window.
- A `claude -p` run and a second-opinion deep job start hidden helpers as before (confirmed in the log).
- A finished helper tab with no typing closes after 10 minutes; typing into it restarts the clock.
- Closing a helper tab before it answers makes the starting session report "closed without answering".
- `/orchestrator-supaconductor:go` on a small task completes with all helpers as tabs.

## Out of scope

- Other terminals than Windows Terminal; macOS and Linux (step aside there).
- A cap on the number of tabs.
- Agent-team teammates (calls with `team_name`): left to the built-in teams feature.
- Sharing code with multi-manager (code is copied).
- Any roster, dashboard or database.

## Technical notes

- TypeScript run directly by Node 25+ (type stripping), ES modules, no runtime npm dependencies.
- Tooling copied from `C:\dev\multi-manager`: `tsc`, ESLint, `node --test`.
- Lessons from multi-manager to keep: strip the caller's `CLAUDECODE`, `CLAUDE_PID` and `CLAUDE_CODE_*`
  variables (except `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`) or the new tab never registers for
  messaging; never start `wt.exe` hidden; pass the tab script as `pwsh -EncodedCommand`; escape `;` for
  `wt.exe`.
