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

---

# Execution Evaluation Report, round 2 (after fix cycle 1)

**Track**: visible-agents_20261128
**Evaluator**: loop-execution-evaluator (dispatcher)
**Date**: 2026-11-28
**Commit evaluated**: 37683fa (fixes 1e8b81a..8bf58b0 merged in d2848bd, then 7340f51 and c94e29d)

## Evaluators dispatched

| Evaluator | Reason | Verdict |
|-----------|--------|---------|
| eval-code-quality | Feature track; new guard, notifier, idle closer and hook code | FAIL (2 blocking) |
| eval-business-logic | Answer delivery, guard, children counting and idle state | FAIL (2 blocking) |
| eval-ui-ux | Not applicable | N/A |
| eval-integration | Not applicable | N/A |

## Structural checks

- Tests: `node --test "test/**/*.test.ts"`: 186/186 pass.
- Type check (the copy of tsc in multi-manager): 0 errors.
- `claude plugin validate .`: passes with warnings. The plugin directory would refuse it for LICENSE_MISSING, and there is no icon. Both are parked for the user (T7.3).
- `npm run check` was not run: ESLint is still not installed.
- The record is kept in progress.md, as in round 1. It lists fix cycle 1 and the two orchestrator fixes made after it.
- Scope alignment: YES. Business doc sync: NO.

## Round-1 items

| Item | Status |
|---|---|
| F1 background start not confirmed | FIXED. waitForStart, `cancelled` plus the fallback warning, and a late pid counts as started (gatekeeper.ts:164-174). |
| F2 background close not reported | FIXED for a top-level parent, verified in a real tab. Caveats are R2-N4 and R2-N5. |
| F3 children race | PARTIAL. The children marker is written after the start (fixed). A closed child wakes its parent helper (fixed in code, not run in a real tab). Interim reply with two children: still open (B2). |
| F4 id collision | FIXED. 6 hex characters and up to 8 retries while the folder exists. |
| F5 recycled pid | FIXED for the tab's own pid (start time plus exit.json, checked before the kill). c94e29d added a new gap when killing children (CQ1). |
| N1, N2 | FIXED, except one small hole (R2-N1). |
| N3, N4, N5 | PARTIAL, documented as known limits. N4 lacks the session-status check (R2-N6). |
| N6, N8, N9, N11, N12, N14 | FIXED. |
| N7, N10, N13, N15 | Recorded as known limits. |

## Final verdict: FAIL

4 blocking issues.

## Blocking issues (fix list)

### B1. A helper that leaves a background job running never answers, and nobody is told (R4, R7; regression from 7340f51)

**Where:**
- `src/catcher.ts:67` skips every Stop while `background_tasks` is non-empty.
- The idle closer starts only once an answer is saved (`:71`).
- The guard keeps looping while the tab is alive (`src/guard.ts:55`).

**Scenario:** a helper starts a dev server, `tail -f` or a Monitor, then gives its final reply. answer.md is never written, so the tab never idle-closes and the guard waits forever. For a background request, the "will arrive as a message" never arrives. For a waiting request, Claude is told after 60 minutes that the answer will come by message, and then nothing comes.

**Fix:**
1. On a Stop skipped at :67, save the reply to `answer-pending.md` (write-then-rename). A later Stop with `background_tasks: []` saves answer.md as now and removes the pending file.
2. Promote a pending reply after a quiet period, for example 5 minutes with no activity or transcript write. Do this in the guard (promote, write `delivered`, notify with the note "its background job was still running") and in the gatekeeper's wait loop.
3. When the tab ends with only a pending reply, the guard sends that reply instead of "closed".
4. Add to HELPER_RULE: stop background shells and monitors you started before your final reply, unless the task is to leave them running.
5. Tests: pending saved then finalized; pending promoted after the quiet period; tab ends with only a pending reply.

### B2. A parent helper can save an interim reply when two children finish close together (round-1 F3 scenario 1, still open)

**Where:** `src/real-deps.ts:280` counts a child as done once `delivered` exists. That marker means the child sent its message, not that the parent has read it.

**Scenario:**
1. C1's message starts a turn in parent helper P.
2. While P writes "got C1, waiting on C2", C2 sends its message and `delivered` is written.
3. C2's message is held until P's turn ends.
4. P's Stop sees both children delivered and saves "waiting on C2" as P's answer.

This is the normal shape for an orchestrator helper that starts parallel workers. The real-tab runs had only one nested child. The mechanism is confirmed in the code; the timing is not confirmed in a real tab.

**Fix:**
1. In the catcher, treat a child as done only when its `delivered` or `closed` marker is older than the newest incoming (user-role) line in the parent's transcript (`transcript_path` from the Stop input).
2. Add a unit test with fake marker times and a fake transcript.
3. In a real tab, run a nested helper with two children that finish at the same moment, several times.

### CQ1. The idle closer can kill unrelated processes through stale ParentProcessId values (from c94e29d)

**Where:** `scripts/idle-watcher.ts:11-21, 43-56`.

**Problem:** the closer kills, with `taskkill /T /F`, every process whose `ParentProcessId` equals the tab's pid. Windows does not clear ParentProcessId when a parent exits. A process left behind by an earlier owner of the same pid number therefore matches, even though the tab's own pid passed the start-time check. Its whole tree is ended.

**Fix:**
1. Query `ProcessId,CreationDate` and keep only children created at or after the wrapper's recorded start time (`readPidRecord(...).startTime`, FILETIME UTC).
2. If the time cannot be read, fall back to killing only the wrapper pid, which has already been checked.
3. Re-check `sameProcess()` right before the kill.
4. Move the filter into src/idle.ts or src/real-deps.ts as a pure function, and test it (an older child is excluded).

### CQ2. The unattended notifier inherits the parent's permission mode and reads text written by the helper

**Where:**
- `src/gatekeeper.ts:94`, `src/real-deps.ts:250`, `scripts/guard.ts`: the mode is passed through.
- `src/guard.ts:106-110`: `--permission-mode <mode>`.
- `src/guard.ts:91-103`: the helper's answer is inlined in the prompt.

**Problem:** with a `bypassPermissions` (or `acceptEdits`) parent, a nobody-watching `claude -p` run gets every tool without asking. Its prompt contains the helper's answer, which can quote web pages, files or tool output (prompt injection). The allow list in notify-settings.json does not limit anything in bypass mode.

**Fix:**
1. Never pass the parent's mode.
2. Run with `--permission-mode dontAsk` (or default), plus `--tools SendMessage,Read` or `--allowedTools`/`--disallowedTools` so that only SendMessage, ListAgents and a Read limited to the helper folder are possible.
3. Check the exact flag names with `claude --help` first.
4. Prefer the long-message file route for all text, so the answer is data to be read, not part of the prompt.
5. Update the notifier-script test, which now asserts `--permission-mode 'acceptEdits'`.
6. Update README:82 if a message is held because the modes differ: a held message is acceptable, while letting a nobody-watching run act with full permissions is not.

## Non-blocking (fix if cheap; otherwise record as known limits)

### Delivery and reporting

- **R2-N1. The late-answer path can still deliver twice** (`catcher.ts:73`).
  - Fix: ask only when `deliver` exists and `delivered` does not.
- **R2-N2. delivered-hook does not read stdin, so any SendMessage after the ask counts as delivery** (`scripts/delivered-hook.ts`, `catcher.ts:91-96`).
  - Fix: parse the PostToolUse input. Write `delivered` only when the recipient is the parent's name. Capture one real payload first to learn the field name.
- **R2-N5. The guard notifies once, with no retry, and an exit code of 0 does not prove a send** (`guard.ts:30-44`).
  - Fix: retry the name lookup and the notify up to 3 times. Add a PostToolUse SendMessage hook in notify-settings that writes `notify-sent`.

### Guard and process checks

- **R2-N3. guard.pid is written only after a PowerShell start-time lookup, 1 to 4 s after start** (`scripts/guard.ts:24`). A child that dies in that gap counts as done for its parent.
  - Fix: write the bare pid first, or have `startGuard` write `child.pid`.
- **R2-N4. A failed start-time lookup counts as "another process"** (`real-deps.ts:75-77, 95`). The result is a false "closed", a child counted as done, or an idle closer that stops watching.
  - Fix: treat an unknown start time as the same process. In `waitingOnHelpers`, use the cheap alive check.

### Tab lifecycle

- **R2-N6. The idle closer can end a long tool call inside a follow-up that arrived by message** (`idle.ts:67-70`).
  - Fix: require the session file's `status === 'idle'`, or add a PreToolUse hook that sets `busy`.
- **R2-N7. A deliver-skipped answer waits for the next Stop.**
  - Fix: retry `sessionName` once or twice, about 200 ms apart.
- **R2-N8. Startup errors are hidden, because the tab script always exits 0** (`tab.ts:117`).
  - Fix: put exit.json's `code` in `guardClosedMessage`.

### Housekeeping

- **R2-N9. Stale comments:** `catcher.ts:89` (the UserPromptSubmit comment sits above `recordDelivery`) and `paths.ts:53` (the `delivered` writer).

## Not yet verified end to end

- A nested child closing and waking its parent helper.
- B1 with a background job that finishes by itself.
- B2 with two children finishing at once.
- The notifier after the CQ2 change.

## Fix order

CQ2, CQ1, B1, B2, then R2-N1, R2-N3, R2-N4, R2-N2, R2-N5. Record the rest as known limits if not fixed.

---

# Execution Evaluation Report, round 3 (after fix cycle 2)

**Track**: visible-agents_20261128
**Evaluator**: loop-execution-evaluator (dispatcher)
**Date**: 2026-11-29
**Commit evaluated**: a94a806 (fix cycle 2: 0c48d94..15443cf; orchestrator fixes 075d651, c91b605)

## Evaluators dispatched

| Evaluator | Reason | Verdict |
|-----------|--------|---------|
| eval-code-quality | Feature track; guard, notifier, idle closer, catcher changes | PASS (non-blocking items) |
| eval-business-logic | Answer delivery, pending answers, children counting (independent reviewer plus dispatcher trace) | PASS (non-blocking items) |
| eval-ui-ux | Not applicable | N/A |
| eval-integration | Not applicable | N/A |

## Structural checks

- Tests: `node --test "test/**/*.test.ts"`: 216/216 pass (metadata says 214; two tests came with c91b605).
- Type check (multi-manager's tsc): 0 errors.
- `claude plugin validate .`: passes; only the ICON_MISSING warning (LICENSE parked for the user, T7.3).
- `npm run check`: not run, ESLint still not installed (NEEDS USER, unchanged).
- plan.md: no open `[ ]` tasks. progress.md records fix cycle 2, the two orchestrator fixes and the real-tab reruns.
- Scope alignment: YES. Business doc sync: NO.

## Round-2 items

| Item | Status |
|---|---|
| CQ2 notifier permissions | FIXED. `--tools SendMessage,ListAgents,Read --strict-mcp-config`, message always in a file read as data, `VA_*` stripped. The parent's mode is still passed, which is an accepted deviation: with only those three tools nothing new is possible. Checked in a real session: an injection line was forwarded as data and nothing ran. |
| CQ1 idle closer children | FIXED. `idleKillTargets` keeps only children created at or after the wrapper start; unknown time means the wrapper only; `sameProcess` is re-checked before the kill. Unit tests, and a hand check of CIM times. |
| B1 background jobs | FIXED. answer-pending.md, promoted by the guard and the wait loop after 5 quiet minutes, sent when the tab ends, plus the HELPER_RULE line. Real tab: a job that ended by itself gave "FINISHED" by message. The 5-minute promotion for a job that never ends is covered by unit tests only. |
| B2 two children | FIXED (sender-name matching instead of marker times; the deviation is explained in progress.md). Real tab: "42 and 81" with two children finishing together. |
| R2-N1, N2, N3, N4, N5, N8, N9 | FIXED. |
| R2-N6, N7, notify exit 0, recycled child pid, promoted-pending tab not idle-closing | Recorded as known limits in the README. |

## Final verdict: PASS

No blocking issues. All 4 round-2 blockers are fixed, and the key paths ran in real tabs. The items below are uncommon timing or model-behaviour edge cases. Fix the cheap ones in a follow-up, or record them as known limits in the README when the track closes.

## Non-blocking (follow-up or known limits)

### Stale or lost answers (uncommon, no fallback)

- **R3-1. Any earlier message from a child counts as its answer** (`src/transcript.ts` `childReported`).
  - Scenario: child C messages parent helper P mid-task. Later C's real answer is held while P is busy. P's Stop sees `delivered` plus the old message, so P's interim reply is saved.
  - Fix: also require the body to contain the head (about 80 characters, trimmed) of the child's answer.md. Keep the name-only check when answer.md is missing.
- **R3-2. A send to the parent after the ask counts as delivery, even a progress note** (`src/catcher.ts` `recordDelivery`).
  - Scenario: the helper replies to the ask with "still working, will send when done". `delivered` is written, so the final answer is never sent.
  - Fix: count the send only when `tool_input.message` contains the head of answer.md. If that field is missing, keep today's behaviour.
- **R3-3. Work done inside the ask's continuation is ignored** (`src/catcher.ts:71`, `stop_hook_active`; found by the dispatcher).
  - Scenario: the helper is asked to deliver an interim reply. Instead it carries on working in that same continuation and finishes there. That Stop has `stop_hook_active: true`, so it is skipped. Later the idle closer ends the tab, and the guard sends the stale reply.
  - Fix: on a `stop_hook_active` Stop with `deliveryAsked` set and no `delivered`, replace the answer if the reply differs, and ask once more (keep a count to avoid a loop). At least, document it.
- **R3-4. Typed follow-ups replace an unsent answer** (`src/catcher.ts:65-75`, c91b605).
  - Scenario: an answer was asked for and not sent, then the person types in the tab. The follow-up reply overwrites answer.md.
  - Fix: skip the replacement when activity.json had `busy: true`, meaning the turn began with UserPromptSubmit.

### Reporting robustness

- **R3-5. The guard writes `delivered`, then gives up after 3 tries in about 10 s** (`src/guard.ts:66-106`). During an API outage the answer is lost; it stays in answer.md.
  - Fix: after the quick tries, back off (for example every 60 s for 30 minutes).
- **R3-6. A notifier timeout can send twice** (`src/real-deps.ts` `notifyWithClaude`). The 180 s `execFile` timeout ends pwsh but not its `claude` child, and the retry sends again.
  - Fix: run `taskkill /T /F` on timeout, or do not retry after a timeout.

### Tab lifecycle and fallbacks

- **R3-7. An interrupted turn (Esc after typing) leaves `busy: true` for ever.** The pending answer is never promoted and the idle closer never fires. This is pre-existing for idle close.
  - Fix: in `shouldClose`, treat `busy` as stale once the transcript has had no write for the idle time.
- **R3-8. The transcript fallback can return the previous turn's text** (`src/transcript.ts` `lastAssistantTextFrom`). It is used only when the Stop input has no `last_assistant_message`.
  - Fix: stop at the first user line that is not a `tool_result`.
- **R3-9. Notifier hardening:** ListAgents is not needed, since the name is known. Under bypass mode, Read is not limited to the helper folder, but the helper could already read the same files.

## Checked and found sound

- Non-helper sessions: Stop, UserPromptSubmit and PostToolUse hooks live only in the helper's own settings file and are gated on `VA_HELPER_ID` (the catcher also on `CLAUDE_CODE_ENTRYPOINT=cli`). The gatekeeper steps aside for `-p`, SDK runs, teams and non-Windows.
- The waiting gatekeeper is bounded: 30 s plus 3600 s at worst, inside the 3700 s hook limit.
- c91b605 cannot loop: one block per genuine turn, and the reply to the ask is skipped. The guard/catcher promotion race is a window of milliseconds.
- 97fee30 cannot kill processes that are not the tab's.

## Carried to close-track (NEEDS USER, unchanged from earlier rounds)

- ESLint / `npm run check`; the full-hour hook time limit (plan-evaluation condition for T3.1: README says it was checked past 10 minutes, not the full hour); the SDK hidden-run check; LICENSE and icon; marketplace install; `/go` end to end.
- Real-tab still open: the 5-minute promotion with a job that never ends; the R2-N2 payload field name (taken from transcripts); the idle closer ending only claude in a real tab.
