# Execution Evaluation Report

**Track**: visible-agents_20261128
**Evaluator**: loop-execution-evaluator (dispatcher)
**Date**: 2026-11-28
**Commit evaluated**: d7f5161 (branch feat/visible-agents)

## Evaluators Dispatched

| Evaluator | Reason | Verdict |
|-----------|--------|---------|
| eval-code-quality | Feature track (type `feature`): new TypeScript plugin code, hooks, scripts | FAIL (2 blocking) |
| eval-business-logic | Core flow: gatekeeper/catcher/idle state, answer return, nested helpers | FAIL (2 blocking) |
| eval-ui-ux | Not applicable (no screens; terminal tabs only) | N/A |
| eval-integration | Not applicable (no external services; Claude Code hooks covered by business-logic) | N/A |

## Structural Checks

- Tests: `node --test "test/**/*.test.ts"`: 131/131 pass.
- Type check (multi-manager tsc copy): 0 errors.
- `claude plugin validate .`: passes, with warnings (no marketplace description, no LICENSE, no icon).
- `npm run check`: NOT RUN. ESLint was never installed (`npm install` is parked until the user approves it). There is no `npm run build`, because the project has no build step.
- plan.md updated: NO, by design. Progress is recorded in progress.md (with commit SHAs) because another agent edits plan.md at the same time. Accepted.
- Scope alignment: YES. The two post-run fixes (f32dba6, d7f5161) came from end-to-end testing and are documented in their commit messages, but not yet in progress.md.
- Skipped tasks: T0.1 Steps 6-7, T1.5 Agent SDK check, T7.2/T7.3 and T8.1 are parked for the user (Revision 2). Phases 5 and 6 were dropped (Revision 2).
- Business doc sync needed: NO. No pricing, model or business decisions were made.

## Final Verdict: FAIL

There are 4 blocking issues. Two of them make spec requirement 7 and two acceptance criteria unmet for every interactive session. Commit f32dba6 widened their reach: interactive sessions send no `run_in_background` field (confirmed in spike/log-e2e*.jsonl), so every interactive helper now takes the background path.

## Blocking issues (fix list)

### F1. The background path never confirms the tab started (spec req 7, README:64)

**Where:** `src/gatekeeper.ts:113-116` returns "started" right after `launch()`. `src/real-deps.ts:66-75` `openTab` resolves when wt.exe spawns, and wt.exe exits after handing off to Terminal.

**Scenario:** pwsh is missing, or the window or profile is bad. The gatekeeper logs `started-background` and Claude is told an answer will come. No answer ever comes: there is no warning and no hidden helper.

**Fix:**
1. Before returning `startedReason`, wait up to `startGraceMs` for `wrapper.pid`. Add a wait mode that also returns once `wrapperAlive() === true`.
2. On never-started, write `cancelled` and return `fallbackWarning(...)`, so the hidden helper runs as requested.
3. Add gatekeeper tests for background-never-started and background-started.
4. Correct README:64.

### F2. A background helper that crashes or is closed before answering is never reported (spec req 7; criterion "closed without answering")

**Where:** the only watcher starts after an answer is captured (`src/catcher.ts:53`). `scripts/idle-watcher.ts:15` just exits when the PID is dead.

**Scenario:** the user closes a background helper's tab before it answers. The starting session waits forever for a message that never comes.

**Fix:**
1. Start a detached guard at launch, after F1 confirms the PID. When `exit.json` appears or the PID dies with no `answer.md`, it writes a `closed` marker.
2. Surface the marker to the parent by either route:
   - Plugin-level `Stop`/`UserPromptSubmit` hooks in hooks.json, which emit `closedReason(id)` once in the session whose id equals the helper's parent session, then mark it reported. These must be no-ops for ordinary sessions.
   - A short notifier session that SendMessages the parent.
3. Document the limit: an idle parent learns this only at its next turn unless a notifier is used.
4. Add tests.

### F3. Race in the children-marker logic (d7f5161): interim replies captured as the answer; closed children never re-wake the parent

**Where:** `src/real-deps.ts:147` counts a child as done once `answer.md` exists. But the child writes `answer.md` (`src/catcher.ts:52`) before its SendMessage delivery turn (`catcher.ts:55-58`).

**Evidence:** helper folders measured during the e2e run show a window of about 5 s per child. `multiply-7-by-6-663f` wrote answer.md at 23:10:07.97, its delivery Stop came at 23:10:13.32, and the parent's answer at 23:10:13.67.

**Scenario 1:** a parent helper has children C1 and C2. It handles C1's message and ends its turn with "still waiting on C2". C2's answer.md already exists but its message has not arrived yet, so the interim reply is captured as the answer.

**Scenario 2:** a child closed without answering makes `waitingOnHelpers` false, but nothing starts another turn in the parent helper, so its answer is never captured.

**Fix:**
1. A child counts as pending until a `delivered` marker exists. The child's catcher writes it on the Stop that follows the deliver instruction.
2. Treat a child with `closed` (F2) as done, and have F2's notifier or hook wake the parent helper.
3. Write the children marker only after `openTab` succeeds (`src/gatekeeper.ts:67-71`), or remove it in the catch at `gatekeeper.ts:106`.
4. Add tests.

**Note:** the "five helpers → five answers" criterion showed 4 of 5. The fifth (`nested-helper-7-times-bb65`, 23:06:49) ran before d7f5161 and captured an interim reply. Re-run the criterion after this fix.

### F4. A helper-id collision returns a stale answer

**Where:** `src/naming.ts:8-9`, `scripts/gatekeeper-hook.ts:21` (`randomBytes(2)`, 65 536 tails), `src/gatekeeper.ts:102-105`.

**Scenario:** helper folders are kept for 7 days. Two helpers with the same first four words (the orchestrator repeats descriptions such as "Evaluate execution") collide at a realistic rate. The new helper reuses the old folder, and `answer.md` already exists. The waiting gatekeeper returns the old answer at once, and the new helper's catcher never captures its own answer.

**Fix:**
1. Generate ids with `randomBytes(3)` or more.
2. Regenerate while `fileExists(helperFiles(env, id).dir)`, up to 8 tries.
3. Add a test for the retry.

### F5. The idle watcher can taskkill an unrelated process tree (recycled PID)

**Where:** `scripts/idle-watcher.ts:14-20`. The same weakness is in `src/real-deps.ts:148-149` `waitingOnHelpers`: a recycled PID makes a dead child count as working forever.

**Scenario:** a tab is closed by hand without writing `exit.json`, Windows reuses its PID, and 10 minutes later `taskkill /T /F` ends some other program and everything it started.

**Fix:**
1. Before killing, break out if `exit.json` exists.
2. Record the wrapper's process start time next to its PID (`src/tab.ts:97`, `(Get-Process -Id $PID).StartTime.ToFileTimeUtc()`). In `isAlive` checks, compare it with the live process's start time, or at least check that the image name is `pwsh`.
3. Apply the same check in `waitingOnHelpers`.

(F5 is counted with F4 as the code-quality evaluator's 2 blocking items; F1-F3 are the business-logic ones.)

## Non-blocking (fix if cheap; otherwise record as known limits)

### Answer delivery

- **N1. A timeout reached while the answer is being written loses the answer** (`src/gatekeeper.ts:132` against `catcher.ts:52,55`).
  - Fix: after writing `deliver`, re-check `answer.md` once. If it exists, return `answerReason`.
- **N2. An answer captured on a `stop_hook_active` Stop is never delivered** (`src/catcher.ts:55`).
  - Fix: replace the guard with a `delivery-asked` marker, and ask whenever `deliver` and `answer.md` exist and the marker is absent.
- **N3. A background answer is dropped silently when the parent session is gone** (`src/catcher.ts:57-58`).
  - Fix: log `deliver-skipped`, and block once with an instruction to tell the user in the tab that the answer is in answer.md.

### Tab lifecycle

- **N4. The idle watcher can kill a helper still working on a follow-up** (`scripts/idle-watcher.ts:17`, `src/idle.ts:31-34`). Examples: a background child is pending, or the follow-up arrived by message, so UserPromptSubmit may not fire.
  - Fix: skip closing while `waitingOnHelpers(id)` is true. Also require the session file `status === 'idle'`.
- **N5. A tiny double-run window around never-started** (`src/tab.ts:95-97`, `gatekeeper.ts:136`).
  - Fix: the tab writes its PID first, then checks `cancelled`. The gatekeeper writes `cancelled`, then re-reads the PID and keeps waiting if one appeared.

### Tab launch and command line

- **N6. Quoting can push a prompt past the command-line limit; a missing exit code counts as success** (`src/setup.ts:43-47`, `src/tab.ts:102-103`).
  - The 25 000-character pointer limit ignores the quote and backslash escaping added for the native call, so a prompt under the limit can still exceed 32 767 characters.
  - A null `$LASTEXITCODE` is recorded as exit code 0.
  - Fix: count the escaped length. Use `$vaCode = if ($null -ne $LASTEXITCODE) { $LASTEXITCODE } elseif ($?) { 0 } else { 1 }`.
- **N7. A prompt starting with `-` may be read as a claude flag** (`src/tab.ts:102`, unconfirmed).
  - Fix: pass `--` before `$vaPrompt`, after checking that claude accepts it.
- **N8. Some Claude Code variables are not stripped** from the new tab: `CLAUDE_PLUGIN_ROOT`, `CLAUDE_PLUGIN_DATA`, `CLAUDE_PROJECT_DIR`, `CLAUDE_ENV_FILE` (`src/real-deps.ts:50`, `src/tab.ts:49`). The two strip lists also differ.
- **N9. An empty `VA_ROOT` picks the wrong window** (`src/gatekeeper.ts:59`).
  - Fix: use `str(deps.env.VA_ROOT) ?? call.sessionId`.
- **N10. pwsh is assumed and not checked** (`src/tab.ts:117`). Documented in the README.

### Hook scripts

- **N11. The catcher parses stdin before the interactive-session check, with an unchecked cast** (`scripts/catcher-hook.ts:10`).
  - Fix: return early unless `CLAUDE_CODE_ENTRYPOINT === 'cli'`, and add an `isRecord` guard.
- **N12. A failed activity write throws before the answer is written** (`src/catcher.ts:46` runs before `:52`).
  - Fix: write the answer first, or wrap the activity write in try/catch.
- **N13. An import-time failure shows a stack-trace hook error on every Agent call** (`scripts/gatekeeper-hook.ts:2-9`), for example on an old Node.
  - Fix: use a tiny dynamic-import launcher with a one-line `systemMessage`, or document the Node 25 requirement prominently.

### Housekeeping

- **N14. `gatekeeper.log` grows without limit.**
  - Fix: rotate it in `appendLog` above 1 MB.
- **N15. Small cleanups:**
  - The `LOCALAPPDATA` fallback is duplicated (`src/paths.ts:8`, `src/terminal-profile.ts:23`).
  - Exports used only inside their own module: `isBackground`, `slug`, `PWSH_ARGS`, `encodeCommand`, `jobSnippet`.
- **N16. progress.md does not record f32dba6 or d7f5161.**
  - Fix: add both commits, the e2e findings behind them, and the new test count (131).

## Test gaps to close with the fixes

- Helper-id collision retry.
- The idle-watcher loop, including recycled PIDs and pending children.
- A PowerShell parse check of the wrapper script with hostile values (`'`, `’`, `‚`, `‛`, `;`, `$`, backticks, a cwd containing spaces or `'`).
- A `;` inside `-d` and `--title`.
- The escaped command-line length.
- The catch paths in the hook scripts.
- Non-object catcher input.
- A PID that appears late in `waitForHelper`.
- Background never-started, and background closed before answering.

## Acceptance criteria status

| Item | Status |
|---|---|
| `npm run check` passes | NEEDS USER: ESLint is not installed. Tests, tsc and validate pass. |
| Proving tests 1-8 recorded with decisions | NEEDS USER: the T1.5 Agent SDK check was not run, and the 1 900 s time-limit result is not recorded. |
| One waiting helper: one tab, answer as its result, no retry | VERIFIED-E2E (3 `waited-answer` entries). The background equivalent is also E2E: the answer arrived by message about 8 s later. |
| Five helpers: five tabs, five answers | UNMET as shown (4/5, a pre-fix interim capture). Re-run after F3. |
| A nested helper opens a second tab in the same window | VERIFIED-E2E |
| `-p` and SDK runs stay hidden (in the log) | `-p`: code and tests only, not in the log. SDK: NEEDS USER. |
| Idle close at 10 min; typing restarts the clock | Close: VERIFIED-E2E. Restart: NEEDS USER (see N4). |
| Closing a tab before it answers gives "closed without answering" | UNMET for interactive (background) calls (F2). Waiting path: code and tests. |
| `/go` on a small task with all helpers as tabs | NEEDS USER: not finished. Exposed to F3. |

| Requirement | Status |
|---|---|
| R1 Intercept every helper start | VERIFIED-E2E |
| R2 Leave screenless runs alone | Code and tests; SDK unverified |
| R3 Tab setup | Code and tests, plus E2E for window, title and folder |
| R4 Answer returned like today | E2E, with defects (F3, F4, N1-N3) |
| R5 Follow-ups by name | NEEDS USER |
| R6 Idle close | E2E (close); typing restart NEEDS USER |
| R7 Never leave the starting session stuck | **UNMET** in interactive sessions (F1, F2) |
| R8 "NEEDS YOU" marker | Dropped per T1.7; README tells the user |
| R9 Log every decision | Code and tests (delivery skips are not logged, N3) |
| R10 Marketplace install | NEEDS USER (no repo, no LICENSE) |
