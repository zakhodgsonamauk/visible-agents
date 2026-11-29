# Execution progress: visible-agents_20261128

Recorded here instead of in plan.md (another agent edits plan.md at the same time).
Run 1: Phase 0 (T0.1 minus Steps 6-7, T0.2) and Phase 2 (T2.1-T2.10), with REVISION 2 applied.
Run 2: Phase 3 (T3.1-T3.3), Phase 4 (T4.1-T4.2) and T7.1. Phases 5 and 6 dropped (Revision 2). Manual tab checks in T3.3/T4.2 left to the coordinator.

Test command: `node --test "test/**/*.test.ts"`.
Type check: `node C:/dev/multi-manager/node_modules/typescript/bin/tsc --noEmit -p tsconfig.json --typeRoots C:/dev/multi-manager/node_modules/@types` (resolves `node` types; works).
ESLint: skipped (not installed).

| Task | Status | Commit | Notes |
|---|---|---|---|
| T0.1 | done (Steps 1, 6, 7 skipped) | de29b22 | No `.claude/settings.json` Stop hook (Step 6, parked by Revision 2 / N12) and no `npm install` (Step 7, needs the user's OK), so no `package-lock.json` yet. `package.json` lists the devDependencies exactly as planned. `.gitignore` already existed with the planned lines plus `spike/out-*.txt`; kept as is. Smoke test passes; tsc (multi-manager copy) passes. |
| T0.2 | done | 731ea79 | `claude plugin validate .` passes with warnings: marketplace has no top-level description; plugin-directory checks want README.md (T7.1), a LICENSE and an icon. Not fixed here (README is T7.1; LICENSE/icon are not in the plan, see Discovered Work). |
| T2.1 | done | 9b55718 | Revision 2 applied: `HelperFiles.task`, `HelperFiles.cancelled`, `isInsideFolder`, `claudeDir`. Deleted `test/smoke.test.ts`. Extra tests: `isInsideFolder` (incl. the folder itself), `claudeDir` with and without `CLAUDE_CONFIG_DIR`. |
| T2.2 | done | 1891a42 | Revision 2 attended check added (`CLAUDE_CODE_SESSION_ATTENDED === '0'` means no screen). Extra tests: `-p` values (`sdk-cli`, `0`), `cli`+`1`. |
| T2.3 | done | 44cb2b4 | As planned. |
| T2.4 | done | cfbb1cc | As planned (fields confirmed in T1.4). |
| T2.5 | done | 03c2720 | Revision 2 applied: `BUILT_IN_TYPES` (general-purpose, claude, Explore, Plan), `pluginDir` -> `--plugin-dir`, `VA_*` stripped, `cancelled` check before the pid write, kill-on-close Job copied from multi-manager (`VaKillOnCloseJob`, `$vaWhy`, `Enable()` without the process-cap parameter, warning text `visible-agents: ...`), `tabCommand(..., useProfile)`. Original first test used `Explore` and expected `--agent`; changed to a plugin type. Checked by hand: generated wrapper script parses with the PowerShell parser (0 errors) and the C# type compiles with Add-Type (Enable not called). |
| T2.6 | done | 0181aab | Revision 2 applied: `HelperSetup` (+`scriptsDir`), Stop/UserPromptSubmit hooks in helper settings, `promptText` + `PROMPT_POINTER_LIMIT = 25_000`, `timeoutReason(id, minutes, messageable = true)`. Review note 5 adopted: `HelperSetup.helperDir` and `permissions.additionalDirectories: [helperDir]`, tested. |
| T2.7 | done | 4ea3f32 | As planned. `DEFAULT_LIMITS.limitMs` stays 60 minutes: the time-limit proving runs (t650/t1900) have no result recorded in `spike/results.md` yet. Revisit if a cap is found. |
| T2.8 | done | 2997797 | Revision 2 (N16) loop: joins the text of all assistant lines after the last user line. Extra tests: several text blocks in one line; trailing tool-only/system lines; empty input. |
| T2.9 | done | 1983853 | Revision 2 applied: `Activity.transcript?`, `shouldClose(activity, now, lastWrite = null, idleMs)`. Review note 2 adopted: `transcript` key only when it is a string (strict deepEqual test). |
| T2.10 | done | c3109c4 | New `src/sessions.ts` as in Revision 2. Review note 6 adopted: several files with the same `sessionId` -> the one with the largest numeric `updatedAt` wins (dated beats undated; no dates -> first match); if that file has no name, null. Commit message not given by the plan; used `feat: find a session's messaging name`. |
| T3.1 | done | 6554d88 | Revision 2 deps and flow; N1 (fake deps default `sessionName: () => 'parent-name'`, `fileExists`, `scriptsDir`, `profileReady`, `prune`) and N2 (`let call`, `let outcome: WaitOutcome`) adopted. Writes `task.md` always and `prompt.md` via `promptText`. 19 tests (all the Revision 2 list plus: long task -> pointer, `--plugin-dir` passed, timeout with no name says "stay in that tab", fork with a record resumes). Condition from the plan re-evaluation met: time-limit result recorded in `spike/results.md` (650 s honoured, 1 900 s still running, limit stays 60 min). |
| T3.2 | done | 666bd68 | N4 imports, N5 (`profileReady` catches and returns false; takes `env = process.env` so it is testable), N8 (`suppressApplicationTitle: false`). `openTab` no longer installs the profile. Tests: profile write-once, fragment path, profile settings; launchEnv, atomic/plain write, readPid, appendLog, pruneHelpers (back-dated folder), profileReady (just installed / ready / unwritable), sessionNameOf, lastWriteMs. |
| T3.3 | done | b59bb12 | `hooks/hooks.json` only `PreToolUse` (`Agent\|Task`, timeout 3700). `scripts/gatekeeper-hook.ts` as in Revision 2 (crash -> `systemMessage`, N4). `test/hooks-config.test.ts` (PreToolUse, scripts exist, only PreToolUse) and new `test/hook-scripts.test.ts`: runs the script as a child process with a non-Agent call and with an Agent call in a no-screen env (`CLAUDE_CODE_ENTRYPOINT=sdk-cli`, `CLAUDE_CODE_SESSION_ATTENDED=0`, temp `LOCALAPPDATA` and `CLAUDE_CONFIG_DIR`): no output, exit 0, log says step-aside. Manual tab check left to the coordinator. `claude plugin validate .` lists the hook. |
| T4.1 | done | 76d1191 | Revision 2 catcher: `EMPTY_ANSWER`, `sessionName` dep, `deliverInstruction(parentName)`, activity carries `transcript` only when given. Empty strings count as missing (`str()`), for the reply, the transcript text and `transcript_path`. 11 tests. |
| T4.2 | done | e78356a | `scripts/catcher-hook.ts`, `activity-hook.ts`, `idle-watcher.ts` (with `lastWriteMs(activity?.transcript)`). Helper hooks are in helper settings, not hooks.json. Tests: helper settings point at existing catcher/activity scripts (and idle-watcher exists); child-process smoke tests: catcher and activity hooks with no `VA_HELPER_ID` exit 0 silently, catcher in a screenless run inside a helper writes nothing, idle-watcher with no id exits 0. Hand check in a temp folder: catcher writes `answer.md` and idle `activity.json`, activity hook flips it to busy. Manual tab checks left to the coordinator. |
| T7.1 | done | 7a8e230 | Plain-language README: one-line install, requirements, what you see, switching off, where files are, when helpers stay hidden, known limits (Revision 2 list, deliver-window race, 60-minute wait and the partly verified hook limit, teammates, Windows Terminal only, permission mode and T1.6 messaging finding, fork, long tasks). No LICENSE (user's choice). |

## Adopted review notes (coordinator, after plan re-review)

1. `paths.ts`: Revision 2 additions are in T2.1, one `node:path` import. Done in 9b55718.
2. `idle.ts` `parseActivity`: `transcript` only when a string. Done in 1983853.
3. `reasons.ts`: `timeoutReason(id, minutes, messageable = true)`. Done in 0181aab, default tested.
4. `tab.ts` Job snippet: class `VaKillOnCloseJob` everywhere, `$vaWhy`. Done in 03c2720 (test asserts no `MmKillOnCloseJob`).
5. `setup.ts`: `HelperSetup.helperDir`, `permissions.additionalDirectories: [helperDir]`. Done in 0181aab, tested.
6. `sessions.ts`: prefer largest `updatedAt`. Done in c3109c4, tested.

## Deviations from the plan

- T0.1: Steps 6 (project Stop hook) and 7 (`npm install`) skipped as instructed; no `package-lock.json`. ESLint not run.
- T2.5: `jobSnippet()` takes no process-cap argument and the C# `Enable()` has no cap code (Revision 2: "no process cap").
- T2.5: first `claudeArgs` test now uses a plugin agent type, because `Explore` no longer gets `--agent`.
- Callers that Phase 3 will write must pass the new arguments: `helperSettings({ ..., scriptsDir, helperDir })`,
  `claudeArgs(call, id, files, pluginDir?)`, `tabCommand(..., useProfile)`, `timeoutReason(id, minutes, messageable)`.
  (Done in run 2: T3.1 passes all four.)

Run 2:

- T3.1: logging goes through `safe` everywhere (Revision 2 says so for log calls); the `fallback` and
  `background-as-waiting` entries included. `sessionName` is called once, before launch; its result also feeds
  `timeoutReason(..., messageable)`.
- T3.2: `profileReady(env = process.env)` (plan: no parameter) so the test can use a temp `LOCALAPPDATA`; the hook
  script calls it as `() => profileReady()`.
- T3.3: hooks-config test also checks the PreToolUse script path and `command: 'node'`. The "helper settings point
  at catcher/activity scripts" test went in with T4.2 (the scripts did not exist before). Smoke tests are in a new
  `test/hook-scripts.test.ts`.
- T4.1: empty strings count as missing (reply, transcript text, `transcript_path`, `VA_PARENT_SESSION`), via `str()`.
- T4.2: `catcher-hook.ts` wraps its work in try/catch: on error it logs `catcher-error`, prints a one-line
  `visible-agents: ...` message to stderr and exits 1 (a non-blocking hook error shown in the helper's tab).
  `activity-hook.ts` swallows errors. Neither was in the plan text.
- T7.1: README install uses the one-line form (Revision 2 / N18). The GitHub repo it names does not exist yet
  (T7.2 needs the user's go), so the install line will not work until then; `--plugin-dir` use is documented too.
- plan.md boxes not ticked; this file is the record. metadata.json not touched (the coordinator owns loop state).

## Discovered work (not implemented)

- [ ] LICENSE file (or `license` in plugin.json): `claude plugin validate .` plugin-directory checks refuse a submission without one.
  Recommendation: add with T7.3 after the user picks a licence.
- [ ] Marketplace top-level description (validate warning) and a plugin icon (directory warning). Recommendation: T7.3.
- [ ] Time limit: 650 s run honoured with `timeout: 3700` (recorded in `spike/results.md`); the 1 900 s run had not
  finished. If it is cut short, set `DEFAULT_LIMITS.limitMs` to the cap minus 2 minutes, fix the `60 minutes`
  gatekeeper test, and update the README's "60-minute wait" limit.
- [ ] ESLint has never run on this code (not installed). Run `npm run check` once the user approves `npm install`.

## Result

Run 1: Phase 0 and Phase 2 done (72 tests).
Run 2: Phase 3, Phase 4 and T7.1 done. 125 tests pass (`node --test "test/**/*.test.ts"`), tsc (multi-manager copy)
passes, `claude plugin validate .` passes with warnings (LICENSE missing, icon, marketplace description).
Still to do by hand (coordinator / user): T3.3 and T4.2 manual tab checks, T8.1.

## Fixes after the end-to-end test (coordinator)

| Commit | What | Why |
|---|---|---|
| f32dba6 | `isBackground`: only an explicit `run_in_background: false` means "the caller waits". | Interactive sessions send no `run_in_background` field, because every helper there runs in the background (spike/log-e2e*.jsonl). So every interactive helper takes the background path. |
| d7f5161 | The gatekeeper records each background helper started by a helper in that helper's `children` folder. The catcher skips replies while a child is still working. | In the e2e test, a helper that started a background helper ended its turn with an interim "waiting" reply, which was saved and delivered as its answer. |

131 tests after these two.

## Fix cycle 1 (execution evaluation, evaluation-report.md)

| Item | Commit | What changed |
|---|---|---|
| F4 | 1e8b81a | Ids end in 6 hex characters (`randomBytes(3)`). The gatekeeper picks another id while that helper's folder exists (up to 8 tries, injected `fileExists`). With no free id, the hidden helper runs with a warning. |
| F5 | 480d9e0 | The tab writes `"PID STARTTIME"` (`ToFileTimeUtc`) to wrapper.pid. `readPid` still returns the pid. `isSameProcess` compares the live start time, read with one `powershell` run and only when the pid is alive; old pid files fall back to the alive check. The idle-watcher loop moved to `runIdleWatcher` in src/idle.ts, with tests. Before the kill it stops if exit.json exists or the pid now belongs to another process. It also skips closing while the helper waits on children (N4). |
| F1 | e364918 | `waitForStart` in src/wait.ts returns `started` or `never-started`. On the background path, the gatekeeper waits up to the 30 s start grace. `never-started` writes `cancelled` and returns the fallback warning. N5 narrowed: after writing `cancelled`, a pid that appears means the tab is running; the tab checks `cancelled` before writing its pid. |
| F3 | 61333ae | The catcher writes `delivery-asked` when it asks, and `delivered` on the next Stop. `waitingOnHelpers` treats a child as pending until `delivered` or `closed`. A child whose tab is gone still counts while its guard runs (`guard.pid`, start-time checked). The children marker is written only after the tab starts, or when a waiting child passes the wait limit. Also N1 (re-check answer.md after writing `deliver`; if present, return it and write `delivered`), N2 (ask whenever `deliver` and answer.md exist and it has not been asked; a late ask points at answer.md) and N3 (`deliver-skipped` logged). |
| F2 | 865d71b | The guard: logic in src/guard.ts, script in scripts/guard.ts, started detached by the gatekeeper with id, parent session, cwd and permission mode. It looks every 5 s. If `delivered` or `closed` exists, it exits. If the helper died without an answer, it writes `closed` and notifies `closedReason`. If it died with an answer, it writes `delivered` and sends the answer. The marker is written before the message, so a woken parent helper already sees the child as done. The notify step runs `claude -p --model haiku --permission-mode <mode> --settings notify-settings.json` through pwsh, with no CLAUDE_CODE_*/VA_* variables, in the helper's cwd. The message goes inline up to 2000 characters, otherwise in notify-message.md. With no parent name, the guard only logs. |
| N6, N8, N9, N11, N12, N14 | 44b33e6 | Exit code via `$vaOk = $?`. Escaped prompt length. One caller-variable rule (`isCallerClaudeVar`) that now also strips the hook variables. Empty `VA_ROOT` counts as unset. The catcher hook checks `cli` before reading stdin and guards non-object input. A failed activity write cannot cost the answer. Log rotation at 1 MB. A PowerShell parse test of the tab and notifier scripts with hostile values. |
| docs | (this commit) | README: background start and close reporting, notifier cost, known limits. `.gitignore` gains `.message-bus/`. This section. |

182 tests pass. tsc (multi-manager copy) passes. `claude plugin validate .` passes with the same warnings.

Not fixed, listed as known limits in the README:
- N5: the remaining window of a few milliseconds.
- N7: a task starting with `-`; `--` is not checked against claude.
- N10/N13: pwsh and Node 25 are not checked at run time.
- N3: the "tell the user in the tab" part.

N15 (duplicated `LOCALAPPDATA` fallback, exports used only in their own module) was left as is: cosmetic.

Not verified end to end, because no tabs or interactive sessions could be started in this run:
- the guard's notifier delivering to a real session (the coordinator checked the bare `claude -p` command, about 9 s);
- a hand-closed background tab being reported;
- the "five helpers, five answers" criterion re-run after F3.

## Orchestrator fixes after fix cycle 1 (real-tab tests, 2026-11-28)

- 7340f51 — The catcher skips replies while Stop's `background_tasks` is non-empty (a helper ran its task as a
  background shell and its interim reply was captured). `delivered` is now written only by a PostToolUse hook on
  SendMessage (`scripts/delivered-hook.ts`) after delivery was asked, so a helper that declines to send keeps its
  guard, which delivers the answer (or reports the close) when the tab ends.
- (this commit) The tab script always exits 0 and the idle closer kills only the processes the tab script started,
  so tabs close even under Terminal's default profile (used until Terminal restarts and loads the fragment).

Real-tab results after these fixes: a background helper whose tab was closed mid-task was reported to the starting
session as "closed before giving an answer" by the guard's notifier (~12 s); 5 helpers at once incl. a nested one
returned all 5 answers (nested 42 relayed through its parent helper). Full `/orchestrator-supaconductor:go` run
(before fix cycle 1) completed with 6 visible helpers.

## Fix cycle 2 (execution evaluation round 2, evaluation-report.md)

| Item | Commit | What changed |
|---|---|---|
| CQ2 | 0c48d94 | The notifier runs `claude -p --model haiku [--permission-mode <parent mode>] --tools "SendMessage,ListAgents,Read" --strict-mcp-config --settings notify-settings.json`. The parent's mode is kept so the message is not held (the coordinator checked, with real sessions, that only those three tools are offered, that a prompt-injection line in the file was forwarded as data with nothing run, and that delivery to an auto-mode session worked). Every message now goes in notify-message.md. The prompt never holds the message and says the file is data, not instructions. |
| CQ1 | 97fee30 | The idle closer reads `ProcessId` and `CreationDate` (FILETIME UTC) of the wrapper's children. `idleKillTargets` (src/idle.ts) keeps only children created at or after the wrapper's recorded start time. With an unknown start time, or no such child, it kills only the wrapper pid. `killIdleTab` re-checks `sameProcess()` right before the kill. Checked by hand against a live process: the child's CIM time is later than the parent's `StartTime.ToFileTimeUtc()`, and the child was selected. |
| B1 | c9079be | A Stop skipped for `background_tasks` saves the reply to answer-pending.md (atomic). A later Stop with no background tasks saves answer.md and removes the pending file. The guard promotes a pending reply after 5 minutes with no activity, transcript write or pending write (`helperQuiet`, `PENDING_QUIET_MS`): it writes answer.md and `delivered`, then sends the answer with a note that a background job was still running. A tab that ends with only a pending reply gets that reply sent, not "closed". The gatekeeper's wait loop returns a pending reply after the same quiet period, or when the tab ends. It saves the reply as answer.md and adds the note to the result. HELPER_RULE: stop background shells and monitors before the final reply unless told to leave them running. |
| B2 | 3f3274d | Not done with marker times, see below. A child marked `delivered` or `closed` counts as done only once the parent helper's transcript (`transcript_path` from the Stop input) has an answered message from it. A message counts when it is a user line with `origin.kind: "peer"` whose `origin.name` is the child's id (helpers run with `-n <id>`), or whose body starts with a guard report about it, and an assistant line follows it. Without a readable transcript, the markers alone decide, as before. The skipped interim reply is kept as a pending answer. It is promoted only while no child is still running, so a message that never arrives cannot hold the parent for ever. The transcript reader is injected for tests. |
| R2-N1 | ea741a7 | The fresh-answer path asks for delivery only when `deliver` exists and `delivered` does not. |
| R2-N3 | df9e993 | `startGuard` writes the spawned guard's pid right after spawn. The guard writes its bare pid first, then "PID STARTTIME" (`recordGuardPid`). |
| R2-N4 | c9d979c | `isSameProcess`: a start time that cannot be read now counts as the same process. `waitingOnHelpers` uses the cheap alive check only. |
| R2-N2 | 59350a0 | delivered-hook parses the PostToolUse stdin. `recordDelivery` writes `delivered` only when `tool_input.to` (the field in real transcripts' SendMessage tool_use input; `recipient` is also read) is the starting session's current name. If the recipient is missing or is an address (contains `:`), or the parent's name is unknown, a send counts as before. No real PostToolUse payload was captured, so the field name comes from transcripts. |
| R2-N5 | 2ee49c5 | The guard tries the name lookup and the notify up to 3 times, 5 s apart. A missing name, a non-zero exit and a throw each count as a failed try. |
| R2-N8 | d036935 | The closed report includes claude's exit code from exit.json when there is one. |
| R2-N9 | 15443cf | Stale comments fixed (paths.ts `delivered`; the catcher's UserPromptSubmit comment moved with R2-N2). The unused `NOTIFY_INLINE_LIMIT` is gone. README updated: what "delivered" means, notifier retries and exit code, and known limits. |

214 tests pass (`node --test "test/**/*.test.ts"`, up from 186). tsc (multi-manager copy) passes. `claude plugin validate .`
passes with the same warnings (icon; LICENSE parked for the user).

### B2: why the marker times were not used

In the real scratch transcripts, a message's `timestamp` is the moment it entered the receiver's transcript.
Compared with `sentAtMs`, that is 10 to 40 ms after the send for an idle receiver, and up to 20 s later when the
message was held until the end of a turn. The child's `delivered` marker is written by its PostToolUse hook only
after SendMessage returns, which takes at least a Node start. So for an idle parent, the marker is almost always
newer than the parent's newest incoming line. The rule "marker older than the newest incoming line" would then never
count that child as done, and the parent would never save its answer. Matching the sender's name and requiring an
assistant line after the message has neither problem.

### Not fixed (known limits, in the README)

- R2-N6: the idle closer can end a tool call that runs more than 10 minutes without a transcript write, inside a
  follow-up that arrived as a message. Needs a session-status check or a PreToolUse busy hook.
- R2-N7: an answer whose delivery ask was skipped (no parent name at that moment) waits for the next Stop or the guard.
- R2-N5 (second half): no notify-sent hook in the notifier. An exit code of 0 still counts as sent.
- R2-N4 trade-off: a recycled pid of a finished child can keep its parent waiting (cheap alive check only).
- B1: a tab whose answer was promoted from a pending reply does not idle-close (the idle closer is started only by
  the catcher). A better reply given after promotion is not sent.
- `conductor/knowledge/errors.json` does not exist in this project, so no error patterns were logged.

### Needs a real-tab check (no tabs or interactive sessions could be started in this run)

- B1: a helper that leaves a dev server or `tail -f` running. Pending saved, promoted after 5 quiet minutes,
  delivered with the note. Also a background job that ends by itself: the later final reply replaces the pending one.
- B2: a nested helper with two children that finish at the same moment, several runs. This also checks the
  assumption that a message held until the end of a turn is written to the transcript only after the Stop hook
  runs. If it were written before, the first Stop would see it unanswered and wait, which is still safe.
- R2-N2: the PostToolUse payload's `tool_input.to` field for SendMessage, by logging one real payload.
- CQ1: the idle closer ending only claude in a real tab, with the tab then closing by itself.
- CQ2: a guard notifier run through the full guard path, after the change (the coordinator checked the bare command).
- A nested child closing and waking its parent helper (carried over from round 2).

## Real-tab checks after fix cycle 2 (2026-11-29), and orchestrator fixes

- First run of "helper A with two children + helper B with a background job" exposed two bugs:
  - 075d651 — B2 rule required an assistant line after the child's message; at Stop time the final reply is not in
    the transcript yet, so helper A's correct answer was only sent by the 5-minute fallback. Presence of the child's
    message in the transcript is enough (held messages are written after the turn ends).
  - c91b605 — helper B's first background job failed instantly, so its interim reply was captured; it held back
    sending, later said FINISHED, but the stale reply was delivered at idle close. While delivery is asked but not
    done, a later genuine turn with nothing running now replaces the answer and asks again.
- Rerun after both fixes: helper A answered "42 and 81" (two children finishing together) and helper B "FINISHED"
  (after its background job), both by message, within ~1 minute.
- Tab closed mid-task with the CQ2-restricted notifier (`--tools SendMessage,ListAgents,Read --strict-mcp-config`):
  starting session told "closed before giving an answer" 17 s after the close.
- Notifier safety check: a prompt-injection line in the message file was forwarded as data; the notifier had only
  ListAgents, Read, SendMessage; nothing ran; the message was delivered (not held) to an auto-mode session.

## Final full-workflow run on the finished code (2026-11-29 00:42-00:47)

`/orchestrator-supaconductor:go` (multiply function) in a tab with the plugin: 5 visible helpers (implement loop →
planner → plan evaluator → executor → execution evaluator), nested two deep, every answer delivered by message
(`guard-exit-delivered` for all 5), `wf2/multiply.js` + 3 passing tests, ~4.5 minutes.
