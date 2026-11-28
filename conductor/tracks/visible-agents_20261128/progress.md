# Execution progress: visible-agents_20261128

Recorded here instead of in plan.md (another agent edits plan.md at the same time).
Scope of this run: Phase 0 (T0.1 minus Steps 6-7, T0.2) and Phase 2 (T2.1-T2.10), with REVISION 2 applied.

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

## Discovered work (not implemented)

- [ ] LICENSE file (or `license` in plugin.json): `claude plugin validate .` plugin-directory checks refuse a submission without one.
  Recommendation: add with T7.1/T7.3 after the user picks a licence.
- [ ] Marketplace top-level description (validate warning) and a plugin icon (directory warning). Recommendation: T7.3.
- [ ] Time-limit proving runs (t650/t1900) have no result in `spike/results.md`; `DEFAULT_LIMITS.limitMs` assumes 60 minutes holds.

## Result

Phase 0 and Phase 2 done. 72 tests pass (`node --test "test/**/*.test.ts"`), tsc (multi-manager copy) passes,
`claude plugin validate .` passes with warnings. metadata.json not touched (partial run; the coordinator owns loop state).
