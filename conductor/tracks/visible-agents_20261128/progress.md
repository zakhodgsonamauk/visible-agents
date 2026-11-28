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
