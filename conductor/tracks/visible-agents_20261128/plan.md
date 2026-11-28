# Visible Agents Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use orchestrator-supaconductor:executing-plans to implement this plan task-by-task.

**Goal:** Make every Claude Code helper (the `Agent` tool) open as a real, visible, messageable Claude Code session in a Windows Terminal tab, with its answer handed back to the starting session as before.

**Architecture:** A Claude Code plugin. A `PreToolUse` hook on `Agent` (the "gatekeeper") opens a Windows Terminal tab running `claude` for the helper, then denies the hidden helper with a reason that carries the helper's answer (waiting requests) or says the answer will arrive by message (background requests). Inside each helper, a `Stop` hook (the "answer catcher") saves the first finished reply where the gatekeeper is watching, and a small detached watcher closes the tab after 10 idle minutes. Screenless runs (Agent SDK, `-p`) are left alone.

**Tech Stack:** TypeScript run directly by Node 25+ (no build step), ES modules, Node built-ins only at runtime; dev tools `typescript`, `eslint`, `typescript-eslint`, `node --test`. Patterns copied from `C:\dev\multi-manager\src\launch\` (`command.ts`, `wrapper.ts`, `runner.ts`, `terminal-profile.ts`).

**Inputs:** `spec.md` (this folder), `conductor/designs/2026-11-28-visible-agents-design.md`, `BRIEF.md`.

---

## REVISION 2 (2026-11-28) — read this first; it overrides the task text below wherever they differ

Made after the proving tests (`spike/results.md`) and the Plan Evaluation Report at the end of this file.
Phase 1 is done except the Agent SDK part of T1.5 and the time-limit result (both parked or pending).

### What the proving tests settled

| Assumption | Result | Code consequence |
|---|---|---|
| Gatekeepers side by side (T1.2) | Yes | Skip Phase 6 (T6.1). |
| Denial carrying the answer accepted (T1.3) | Yes, incl. 30 000-char answers | `src/reasons.ts` as planned. |
| Fields (T1.4) | `run_in_background`, top-level `permission_mode`, Stop has `last_assistant_message` | `src/hook-input.ts` as planned. |
| Screen (T1.5) | interactive: `ENTRYPOINT=cli`, `SESSION_ATTENDED=1`; `-p`: `sdk-cli`, `0` | `checkScreen` also requires `CLAUDE_CODE_SESSION_ATTENDED !== '0'`. |
| Messaging (T1.6) | Works in default mode without approval; unnamed sessions get a derived name the helper cannot guess | New `src/sessions.ts`: look the parent's current name up in `~/.claude/sessions/<pid>.json` by `sessionId`. No session file → treat a background request as waiting. |
| NEEDS YOU (T1.7) | Claude Code owns the tab title | Skip Phase 5 (T5.1). Keep `bellStyle`. |
| Flags (T1.8) | Plugin agent types work with `--agent`; built-ins do not; fork works only with a conversation record; 20 000-char prompt via file intact | `BUILT_IN_TYPES = general-purpose, claude, Explore, Plan`; fork only if `transcript_path` exists; prompts over 25 000 chars use a pointer to `task.md`. |
| Detached watcher (T1.9) | Survives | Keep `startIdleWatcher`. |

### Plan review fixes adopted

1. **Helper hooks live in each helper's settings file**, not in `hooks/hooks.json` (review fix 1). `hooks/hooks.json`
   holds only the `PreToolUse` gatekeeper. `helperSettings()` writes `Stop` → `catcher-hook.ts` and
   `UserPromptSubmit` → `activity-hook.ts` with absolute paths. When the plugin is loaded with `--plugin-dir`
   (not from `~/.claude/plugins`), helpers get the same `--plugin-dir` so nested helpers work in development.
2. Review fix 2: satisfied by T1.2 data (each hook slept the full 20 s; env reached the hook).
3. Review fix 3: time-limit runs with `timeout: 3700` in progress (`settings-t650.json`, `settings-t1900.json`). If
   Claude Code caps hook time below 3700 s, set `DEFAULT_LIMITS.limitMs` to the cap minus 2 minutes.
4. Review fix 4: satisfied by T1.3 (30 378-char reason intact).
5. Review fix 5: DAG corrected below.
6. Non-blocking adopted: N1 (transcript last-write time counts as activity), N2 (`cancelled` marker), N3 (nothing
   after the tab opens may fall through to the hidden helper; logging is wrapped), N4 (hook-script crash writes a
   `systemMessage`), N5 (empty answer placeholder), N6 (25 000-char pointer fallback), N8 (use `--profile` only if
   the profile already existed), N12 (no project Stop hook until the user approves installing tools), N14 (strip
   `VA_*`; kill-on-close Job copied from multi-manager), N15 (prune helper folders older than 7 days), N16
   (transcript fallback joins trailing assistant blocks), N18 (one-line install), N19 (grace period in message),
   N20 (document model default). Not adopted: N7 (checked by hand in T8.1), N9 (no team test), N21.

### Needs the user's OK (parked; do not do these unattended)

- `npm install` of the dev tools (T0.1 Step 7) and the project Stop hook (T0.1 Step 6).
- T1.5 Agent SDK check (edits `~/.claude/settings.json`).
- T7.2 GitHub repo and visibility; T7.3 marketplace listing.

Until `npm install` is approved: run tests with `node --test "test/**/*.test.ts"` (no packages needed) and type
check with the TypeScript copy in multi-manager:
`node C:/dev/multi-manager/node_modules/typescript/bin/tsc --noEmit -p tsconfig.json --typeRoots C:/dev/multi-manager/node_modules/@types`
(if that cannot resolve `node` types, record it and rely on tests). ESLint waits for the install.
`claude plugin validate .` needs no packages.

### Revised DAG

```
T0.1 (minus Steps 6-7) ─ T0.2
T0.1 ─ T2.1 ─ T2.2, T2.3, T2.6, T2.7, T2.8, T2.9, T2.10 (side by side) ; T2.4 ─ T2.5
all T2.* ─ T3.1 ─ T3.2 ─ T3.3 ─ T4.1 ─ T4.2 ─ T7.1 ─ T8.1 (needs the user at the keyboard)
```

### Revised code (replaces the matching blocks in the tasks below; tests change to match)

**`src/paths.ts`** — add to `HelperFiles` and `helperFiles()`:
`task: join(dir, 'task.md')` (the full task), `cancelled: join(dir, 'cancelled')`; and add:

```ts
import { relative, isAbsolute } from 'node:path';

/** True if `path` is `folder` or inside it. */
export function isInsideFolder(path: string, folder: string): boolean {
  const rel = relative(folder, path);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function claudeDir(env: Env): string {
  return env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
}
```

Tests: `isInsideFolder('C:\\a\\b', 'C:\\a')` true, `('C:\\ab', 'C:\\a')` false, `('D:\\a', 'C:\\a')` false.

**`src/screen.ts`** — after the entry-point check add:

```ts
  if (env.CLAUDE_CODE_SESSION_ATTENDED === '0') return { screen: false, why: 'session is not attended' };
```

Test: `{ CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_SESSION_ATTENDED: '0' }` → no screen.

**New task T2.10 — `src/sessions.ts`**

```ts
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { claudeDir, type Env } from './paths.ts';
import { isRecord, str } from './util.ts';

export function sessionsDir(env: Env): string {
  return join(claudeDir(env), 'sessions');
}

/** Current messaging name of a running session, from Claude Code's own <pid>.json session files (proving test T1.6). */
export function findSessionName(contents: string[], sessionId: string): string | null {
  for (const content of contents) {
    try {
      const data: unknown = JSON.parse(content);
      if (isRecord(data) && data.sessionId === sessionId) return str(data.name) ?? null;
    } catch {
      // a file caught mid-write; skip it
    }
  }
  return null;
}

export function readSessionFiles(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    try {
      return [readFileSync(join(dir, name), 'utf8')];
    } catch {
      return [];
    }
  });
}
```

Tests: finds the name for a matching `sessionId`; null when absent; skips junk JSON; null when `name` missing;
`readSessionFiles` on a temp folder with two `.json` files and one `.key` file returns two contents; on a missing
folder returns `[]`.

**`src/setup.ts`** — replace `HelperIdentity`/`helperSettings`, add `promptText`:

```ts
import { join } from 'node:path';

export interface HelperSetup {
  id: string;
  /** Session id of the top-level session; picks the Terminal window for nested helpers. */
  root: string;
  /** Session id of the session that started this helper; where a message answer goes. */
  parentSessionId: string;
  /** Absolute folder of this plugin's scripts. */
  scriptsDir: string;
}

export function helperSettings(s: HelperSetup): string {
  const hook = (script: string, timeout: number) => [
    { hooks: [{ type: 'command', command: 'node', args: [join(s.scriptsDir, script)], timeout }] },
  ];
  const settings = {
    env: { VA_HELPER_ID: s.id, VA_ROOT: s.root, VA_PARENT_SESSION: s.parentSessionId },
    // Lets a helper deliver a message answer without stopping to ask (proving test T1.6).
    permissions: { allow: ['SendMessage', 'ListAgents'] },
    // Only helpers run these, so they live here and not in hooks/hooks.json (plan review fix 1).
    hooks: { Stop: hook('catcher-hook.ts', 15), UserPromptSubmit: hook('activity-hook.ts', 5) },
  };
  return `${JSON.stringify(settings, null, 2)}\n`;
}

/** Windows caps a command line at 32 767 characters, so very long tasks are passed as a pointer to task.md. */
export const PROMPT_POINTER_LIMIT = 25_000;

export function promptText(task: string, taskFile: string): string {
  if (task.length <= PROMPT_POINTER_LIMIT) return task;
  return `Your task is long, so it is in a file. Read ${taskFile} in full first, then do exactly what it says.`;
}
```

Tests: settings env and allow-list as before; `hooks.Stop[0].hooks[0].args[0]` ends with `catcher-hook.ts` and
starts with `scriptsDir`; `promptText` returns the task at 25 000 chars and a pointer naming the file at 25 001.

**`src/tab.ts`** — changes:

```ts
const BUILT_IN_TYPES = new Set(['general-purpose', 'claude', 'Explore', 'Plan']);

export function claudeArgs(call: AgentCall, id: string, files: HelperFiles, pluginDir?: string): string[] {
  const args = ['-n', id];
  if (call.subagentType === 'fork') args.push('--resume', call.sessionId, '--fork-session');
  else if (call.subagentType !== undefined && !BUILT_IN_TYPES.has(call.subagentType)) args.push('--agent', call.subagentType);
  if (call.model !== undefined) args.push('--model', call.model);
  if (call.permissionMode !== undefined) args.push('--permission-mode', call.permissionMode);
  if (pluginDir !== undefined) args.push('--plugin-dir', pluginDir);
  args.push('--settings', files.settings, '--append-system-prompt-file', files.rule);
  return args;
}
```

`STRIP_ENV` also removes `VA_*` (`-or $_.Name -like 'VA_*'`). `wrapperScript` order: marker comment;
`$ErrorActionPreference`; `if (Test-Path -LiteralPath <cancelled>) { exit 0 }`; write pid; kill-on-close Job
snippet (copy `JOB_TYPE` and `jobSnippet()` from `C:\dev\multi-manager\src\launch\wrapper.ts`, rename the C# class
to `VaKillOnCloseJob`, no process cap, warning text `visible-agents: ...`); `STRIP_ENV`; `Set-Location`; read
prompt; run claude; record exit. `tabCommand(wtPath, window, title, cwd, script, useProfile: boolean)` adds
`'--profile', WT_PROFILE` only when `useProfile`. Tests: `Explore` gives no `--agent`; plugin type
`orchestrator-supaconductor:loop-executor` gives `--agent`; `pluginDir` adds `--plugin-dir`; script has the
cancelled check before the pid write and contains `VaKillOnCloseJob` and `VA_*`; `useProfile: false` omits
`--profile`.

**`src/reasons.ts`** — `timeoutReason(id, minutes, messageable: boolean)`: when not messageable, end with
"Its answer will stay in that tab; message the session named "<id>" to get it." instead of "will arrive as a
message". `fallbackWarning` unchanged.

**`src/transcript.ts`** — replace the loop (N16: Claude Code writes one line per content block):

```ts
export function lastAssistantTextFrom(jsonl: string): string | null {
  const lines = jsonl.split('\n').filter((line) => line.trim() !== '');
  const texts: string[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    let entry: unknown;
    try {
      entry = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (!isRecord(entry)) continue;
    if (entry.type === 'assistant' && isRecord(entry.message) && Array.isArray(entry.message.content)) {
      const blockTexts = entry.message.content.flatMap((block) =>
        isRecord(block) && block.type === 'text' && typeof block.text === 'string' ? [block.text] : []);
      texts.unshift(...blockTexts);
      continue;
    }
    if (entry.type === 'user' && texts.length > 0) break;
  }
  return texts.length > 0 ? texts.join('\n') : null;
}
```

Test: lines `[assistant 'first'] [user] [assistant 'part 1'] [assistant tool_use] [assistant 'part 2'] [junk]` →
`'part 1\npart 2'`.

**`src/idle.ts`** — `Activity` gains optional `transcript?: string` (parsed when a string);
`shouldClose(activity, now, lastWrite: number | null = null, idleMs = IDLE_MS)`: false when null or busy;
otherwise `now - Math.max(activity.at, lastWrite ?? 0) >= idleMs`. Test: a recent `lastWrite` keeps it open.

**`src/gatekeeper.ts`** — deps and flow:

```ts
export interface GatekeeperDeps {
  env: Env;
  platform: string;
  wtPath: string;
  random: () => string;
  writeFile: (path: string, content: string) => void;
  openTab: (command: Command) => Promise<void>;
  waitFor: (files: HelperFiles, limits: WaitLimits) => Promise<WaitOutcome>;
  log: (entry: LogEntry) => void;
  /** Absolute folder of this plugin's scripts. */
  scriptsDir: string;
  /** Set when the plugin was loaded with --plugin-dir, so helpers load it the same way. */
  pluginDir?: string;
  fileExists: (path: string) => boolean;
  /** Current messaging name of a running session, or null when it has none. */
  sessionName: (sessionId: string) => string | null;
  /** Installs the Terminal profile if missing; true only if it was already there (Terminal reads new profiles on restart). */
  profileReady: () => boolean;
  /** Best-effort removal of helper folders older than 7 days. */
  prune: () => void;
  limits?: WaitLimits;
}

function safe(action: () => void): void {
  try {
    action();
  } catch {
    // must never change the outcome
  }
}
```

Flow of `runGatekeeper` (log calls go through `safe`):
1. Parse; step aside for unreadable input, teammates, no screen (as before).
2. `if (call.subagentType === 'fork' && !deps.fileExists(call.transcriptPath)) call = { ...call, subagentType: undefined }`.
3. `const messageable = deps.sessionName(call.sessionId) !== null`; if `call.background && !messageable`, set
   `background: false` and log `background-as-waiting`.
4. `safe(deps.prune)`.
5. `launch()` writes `settings` (with `scriptsDir`), `task` (full prompt), `prompt` (`promptText`), `rule`,
   `deliver` if background; builds `claudeArgs(call, id, files, deps.pluginDir)`; opens
   `tabCommand(..., deps.profileReady())`. Any throw → fallback `systemMessage` (as before).
6. From here the tab is open; nothing may return null. Background → `deny(startedReason(id))`.
7. `let outcome; try { outcome = await deps.waitFor(files, limits) } catch { outcome = { kind: 'timeout' } }`.
8. `answer` → deny answer; `closed` → deny closed; `timeout` → `safe(() => deps.writeFile(files.deliver, ''))`,
   deny `timeoutReason(id, minutes, messageable)`; `never-started` → `safe(() => deps.writeFile(files.cancelled, ''))`,
   `systemMessage(fallbackWarning(\`the tab did not start within ${Math.round(limits.startGraceMs / 1000)} seconds\`))`.

New tests (plus the old ones adapted to the new deps): fork without transcript runs plain; background with no
session name waits and returns the answer; prune throwing does not matter; log throwing after the tab opened still
returns the answer; waitFor rejecting gives the timeout denial; never-started writes `cancelled`; settings file
contains the catcher hook path under `scriptsDir`; `profileReady() === false` omits `--profile`.

**`src/catcher.ts`** — changes:

```ts
export const EMPTY_ANSWER = '(The helper finished without writing a text reply. Look at its tab for what it did.)';

export interface CatcherDeps {
  exists: (path: string) => boolean;
  writeAtomic: (path: string, content: string) => void;
  lastAssistantText: (transcriptPath: string) => string | null;
  startIdleWatcher: (id: string) => void;
  /** Current messaging name of a running session, or null. */
  sessionName: (sessionId: string) => string | null;
  now: () => number;
}

export function deliverInstruction(parentName: string): string {
  return `Now deliver your answer: the session that started you is not waiting for it. SendMessage your complete answer above, unchanged, to the session named "${parentName}". Send it once.`;
}
```

In `runCatcher`: activity written as `{ busy: false, at, transcript }` (transcript only when given); answer =
first non-empty of `last_assistant_message`, transcript text, `EMPTY_ANSWER`; delivery block only when the deliver
flag exists, `stop_hook_active` is not true, and `deps.sessionName(VA_PARENT_SESSION)` is not null (name goes in the
instruction). Tests adapted: empty `last_assistant_message` falls back to transcript, then to `EMPTY_ANSWER`; no
block when the parent has no name.

**`src/real-deps.ts`** — `openTab` no longer installs the profile. Add:

```ts
export function profileReady(): boolean {
  return !ensureTerminalProfile(process.env).written;
}

export function pruneHelpers(env: Env, now = Date.now(), maxAgeMs = 7 * 24 * 60 * 60_000): void {
  const dir = join(dataDir(env), 'helpers');
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    const path = join(dir, name);
    try {
      if (now - statSync(path).mtimeMs > maxAgeMs) rmSync(path, { recursive: true, force: true });
    } catch {
      // in use or already gone
    }
  }
}

export function sessionNameOf(env: Env): (sessionId: string) => string | null {
  return (sessionId) => findSessionName(readSessionFiles(sessionsDir(env)), sessionId);
}

export function lastWriteMs(path: string | undefined): number | null {
  if (path === undefined) return null;
  try {
    return statSync(path).mtimeMs;
  } catch {
    return null;
  }
}
```

Test `pruneHelpers` with a temp `LOCALAPPDATA`, one folder back-dated with `utimesSync` and one fresh.

**`hooks/hooks.json`** — only `PreToolUse` (matcher `Agent|Task`, timeout 3700). `test/hooks-config.test.ts`:
keep the PreToolUse and scripts-exist tests; replace the T4.2 test with "no Stop or UserPromptSubmit hooks in
hooks.json" and "helper settings point at catcher-hook.ts and activity-hook.ts, which exist".

**`scripts/gatekeeper-hook.ts`**:

```ts
// PreToolUse hook on Agent: opens the helper as a visible tab (see src/gatekeeper.ts).
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { runGatekeeper } from '../src/gatekeeper.ts';
import { claudeDir, isInsideFolder } from '../src/paths.ts';
import { appendLog, openTab, profileReady, pruneHelpers, sessionNameOf, waitForFiles, writeFileMkdir } from '../src/real-deps.ts';
import { fallbackWarning } from '../src/reasons.ts';

const scriptsDir = import.meta.dirname;
const pluginRoot = join(scriptsDir, '..');
const installed = isInsideFolder(pluginRoot, join(claudeDir(process.env), 'plugins'));

try {
  const output = await runGatekeeper(await text(process.stdin), {
    env: process.env,
    platform: process.platform,
    wtPath: 'wt.exe',
    random: () => randomBytes(2).toString('hex'),
    writeFile: writeFileMkdir,
    openTab,
    waitFor: waitForFiles,
    log: (entry) => appendLog(process.env, entry),
    scriptsDir,
    ...(installed ? {} : { pluginDir: pluginRoot }),
    fileExists: existsSync,
    sessionName: sessionNameOf(process.env),
    profileReady,
    prune: () => pruneHelpers(process.env),
  });
  if (output !== null) process.stdout.write(JSON.stringify(output));
} catch (error) {
  // Never leave the session stuck: the hidden helper runs as usual, with a one-line warning (spec requirement 7).
  const why = error instanceof Error ? error.message : String(error);
  try {
    appendLog(process.env, { decision: 'error', why: error instanceof Error ? error.stack ?? why : why });
  } catch {
    // nothing more we can do
  }
  process.stdout.write(JSON.stringify({ systemMessage: fallbackWarning(`visible-agents failed: ${why}`) }));
}
```

**`scripts/catcher-hook.ts`** passes `sessionName: sessionNameOf(process.env)`. **`scripts/idle-watcher.ts`**
computes `const activity = parseActivity(readOrNull(files.activity))` and calls
`shouldClose(activity, Date.now(), lastWriteMs(activity?.transcript))`.

**README (T7.1)** — one-line install:
`claude plugin marketplace add zakhodgsonamauk/visible-agents && claude plugin install visible-agents@visible-agents`.
Known limits add: built-in Explore/Plan helpers run as plain Claude; a helper with no model given uses your
default model, not the starting session's; a background answer is delivered only when the starting session has a
Claude Code session file (otherwise the start waits instead); first helper after install may open with the default
Terminal profile until Terminal restarts; Agent SDK detection relies on `CLAUDE_CODE_ENTRYPOINT` and
`CLAUDE_CODE_SESSION_ATTENDED` (SDK run not yet verified).

---

## Ground rules for the builder

- Work on a branch, not `main`: `git checkout -b feat/visible-agents` from `design/visible-agents`.
- Phase 1 (proving tests) decides details that later tasks assume. Each assumption is marked
  **[confirm in T1.x]**. After T1.10, update the marked code and tests to match the results before going on.
- Every file in `src/` is pure logic with its outside-world actions passed in, so tests use fakes and never open
  windows. Only `src/real-deps.ts`, `src/terminal-profile.ts` and `scripts/*.ts` touch the real system.
- Run `npm run check` before every commit once T0.1 is done.
- Never start `wt.exe` with `windowsHide: true`: it hides the new Terminal window too (multi-manager spike).

## DAG (what can run side by side)

```
T0.1 ─┬─ T0.2
      ├─ T1.1 ─ T1.2 … T1.9 (any order) ─ T1.10 (decision gate)
      └─ T2.1 ─┬─ T2.2, T2.3, T2.4, T2.5, T2.6, T2.7, T2.8, T2.9 (side by side)
               └────────────┐
T1.10 + T2.* ─ T3.1 ─ T3.2 ─ T3.3
T1.10 + T2.* ─ T4.1 ─ T4.2
T3.3 + T4.2 ─ T5.1 (only if T1.7 found a way)
T1.10 ─ T6.1 (only if T1.2 shows gatekeepers run one after another)
T3.3 + T4.2 ─ T7.1 ─ T7.2 ─ T7.3
everything ─ T8.1 (hand click-through test)
```

---

## Phase 0: Scaffold

### Task T0.1: Project tooling and check command

**Files:**
- Create: `package.json`, `tsconfig.json`, `eslint.config.js`, `.gitignore`, `.claude/settings.json`

**Step 1: Ask the user to approve installing the dev tools** (TypeScript, ESLint, typescript-eslint, Node type
definitions). The project's start-up hook requires this approval. Do not install without it.

**Step 2: Write `package.json`**

```json
{
  "name": "visible-agents",
  "version": "0.1.0",
  "private": true,
  "description": "Claude Code plugin: every helper opens as a visible, messageable session in its own Windows Terminal tab",
  "type": "module",
  "engines": { "node": ">=25" },
  "scripts": {
    "typecheck": "tsc --noEmit -p tsconfig.json",
    "lint": "eslint .",
    "test": "node --test \"test/**/*.test.ts\"",
    "check": "npm run typecheck && npm run lint && npm run test && claude plugin validate ."
  },
  "devDependencies": {
    "@eslint/js": "10.0.1",
    "@types/node": "25.9.9",
    "eslint": "10.13.0",
    "typescript": "6.0.3",
    "typescript-eslint": "8.72.0"
  }
}
```

**Step 3: Write `tsconfig.json`** (same as multi-manager)

```json
{
  "compilerOptions": {
    "target": "esnext",
    "lib": ["esnext"],
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "moduleDetection": "force",
    "types": ["node"],
    "strict": true,
    "noEmit": true,
    "allowImportingTsExtensions": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true,
    "skipLibCheck": true
  },
  "include": ["src", "scripts", "test"]
}
```

**Step 4: Write `eslint.config.js`**

```js
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  // conductor/ holds plans and throwaway proving-test scripts, not plugin code.
  { ignores: ['node_modules/**', 'conductor/**', '.claude/**'] },
  js.configs.recommended,
  tseslint.configs.recommended,
);
```

**Step 5: Write `.gitignore`**

```
node_modules/
conductor/tracks/*/spike/log*.jsonl
```

**Step 6: Write `.claude/settings.json`** (runs the check whenever Claude finishes a turn in this project)

```json
{
  "hooks": {
    "Stop": [
      { "hooks": [ { "type": "command", "command": "npm run check --silent", "timeout": 300 } ] }
    ]
  }
}
```

**Step 7:** Run `npm install`. Expected: installs 5 dev packages, no errors.

**Step 8:** Create an empty placeholder test so the runner has something: `test/smoke.test.ts`

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('test runner works', () => {
  assert.equal(1 + 1, 2);
});
```

Run: `npm run typecheck && npm run lint && npm test`. Expected: all pass, 1 test.
(`claude plugin validate .` fails until T0.2; that is expected here.)

**Step 9: Commit**

```bash
git add package.json package-lock.json tsconfig.json eslint.config.js .gitignore .claude/settings.json test/smoke.test.ts
git commit -m "chore: add project tooling and check command"
```

### Task T0.2: Plugin skeleton

**Files:**
- Create: `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `hooks/hooks.json`

**Step 1: Write `.claude-plugin/plugin.json`**

```json
{
  "name": "visible-agents",
  "version": "0.1.0",
  "description": "Every Claude Code helper opens as a visible, messageable session in its own Windows Terminal tab instead of running hidden.",
  "author": { "name": "zakhodgsonamauk" },
  "keywords": ["subagents", "visibility", "windows-terminal", "multi-session"]
}
```

**Step 2: Write `.claude-plugin/marketplace.json`** (lets anyone install straight from this repo)

```json
{
  "name": "visible-agents",
  "owner": { "name": "zakhodgsonamauk", "url": "https://github.com/zakhodgsonamauk" },
  "plugins": [
    {
      "name": "visible-agents",
      "source": "./",
      "description": "Every Claude Code helper opens as a visible, messageable session in its own Windows Terminal tab.",
      "version": "0.1.0"
    }
  ]
}
```

**Step 3: Write `hooks/hooks.json` with no hooks yet**

```json
{ "hooks": {} }
```

**Step 4:** Run `npm run check`. Expected: all pass including `claude plugin validate .`.
If validate rejects the marketplace `source: "./"`, check `claude plugin validate --help` and the plugin
marketplace docs, and fix the field (do not drop the file).

**Step 5: Commit**

```bash
git add .claude-plugin hooks/hooks.json
git commit -m "chore: add plugin skeleton"
```

---

## Phase 1: Proving tests

All files for this phase live in `conductor/tracks/visible-agents_20261128/spike/`. They are throwaway and
not part of the plugin. Record every result in `spike/results.md` as you go: what you ran, what you saw
(quote log lines), and the decision. Run each test in a scratch folder, e.g. `C:\dev\va-scratch`, so test
sessions do not touch this project.

### Task T1.1: Logging hook harness

**Files:**
- Create: `spike/log-hook.ts`, `spike/settings-log.json`, `spike/results.md`

**Step 1: Write `spike/log-hook.ts`**

```ts
// Throwaway proving-test hook: logs its input and a few environment variables, optionally sleeps,
// optionally denies an Agent call with a fixed reason. Configured only through spike settings files.
import { appendFileSync } from 'node:fs';
import { text } from 'node:stream/consumers';
import { setTimeout as delay } from 'node:timers/promises';

const LOG = process.env.SPIKE_LOG ?? 'C:/dev/visible-agents/conductor/tracks/visible-agents_20261128/spike/log.jsonl';
const raw = await text(process.stdin);
const input = JSON.parse(raw) as Record<string, unknown>;
const started = new Date().toISOString();
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => /^(CLAUDE|VA_|WT_SESSION|TERM_PROGRAM|SPIKE_)/.test(key)),
);
const sleepMs = Number(process.env.SPIKE_SLEEP_MS ?? '0');
if (input.hook_event_name === 'PreToolUse' && sleepMs > 0) await delay(sleepMs);
appendFileSync(LOG, `${JSON.stringify({ started, ended: new Date().toISOString(), pid: process.pid, stdinIsTTY: process.stdin.isTTY ?? false, env, input })}\n`);
const reason = process.env.SPIKE_DENY_REASON;
if (reason !== undefined && input.hook_event_name === 'PreToolUse') {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
  }));
}
```

**Step 2: Write `spike/settings-log.json`** (logs `Agent` calls, end of turn, notifications and prompts)

```json
{
  "hooks": {
    "PreToolUse": [{ "matcher": "Agent|Task", "hooks": [{ "type": "command", "command": "node", "args": ["C:/dev/visible-agents/conductor/tracks/visible-agents_20261128/spike/log-hook.ts"], "timeout": 700 }] }],
    "Stop": [{ "hooks": [{ "type": "command", "command": "node", "args": ["C:/dev/visible-agents/conductor/tracks/visible-agents_20261128/spike/log-hook.ts"], "timeout": 15 }] }],
    "Notification": [{ "hooks": [{ "type": "command", "command": "node", "args": ["C:/dev/visible-agents/conductor/tracks/visible-agents_20261128/spike/log-hook.ts"], "timeout": 15 }] }]
  }
}
```

**Step 3:** Smoke test: in `C:\dev\va-scratch` run `claude --settings <path>\spike\settings-log.json`, ask
"use a helper to list the files here". Expected: `spike/log.jsonl` gains a `PreToolUse` line and a `Stop` line.

**Step 4:** Create `spike/results.md` with a heading per test T1.2-T1.9. Commit the harness (not the log).

### Task T1.2: Do gatekeepers run side by side?

Copy `settings-log.json` to `settings-s2.json` and add `"env": { "SPIKE_SLEEP_MS": "20000" }`. Start a session
with it and ask: "Start 5 helpers at once, in one message, each answering 'what is 2+N' for N=1..5."
Read the 5 `PreToolUse` lines: if their `started` times are within ~2 seconds of each other, they run side by
side (**PASS: no backup tool needed, skip T6.1**). If each starts ~20 seconds after the previous, they run one
after another (**FAIL: do T6.1**). Record both the times and the decision.

### Task T1.3: Does Claude accept an answer carried in a denial?

Copy to `settings-s3.json` with `"env": { "SPIKE_DENY_REASON": "<the exact text answerReason() produces in T2.6 for id 'sum-check-3f2a' and answer 'The sum is 42.'>" }`.
Ask: "Use a helper to work out the sum." Expected PASS: Claude reports "42" from the reason and does not call
`Agent` again (one `PreToolUse` line). Repeat inside `/orchestrator-supaconductor:status` or any small
supaconductor command that dispatches a helper, and once with a background request ("start a background
helper to..."). If Claude retries, try rewording `answerReason` (keep the wording in `src/reasons.ts` in sync)
and record which wording works.

### Task T1.4: Which input fields does the hook get?

From the T1.1-T1.3 logs, record the exact `tool_input` keys and top-level keys for: a normal helper, a helper
Claude starts in the background, a `fork` helper (ask "fork a helper to..."), and an `Explore` helper.
Answer these, each **[confirm in T1.4]** in later code:
- Field that marks a background request (assumed `tool_input.run_in_background === true`). Note: in this
  setup helpers may run in the background by default; record what the field says when nothing is asked for.
- Field with the permission mode (assumed top-level `permission_mode`) and its values.
- Field that marks an agent-team teammate (assumed `tool_input.team_name`).
- Whether `Stop` input has `last_assistant_message` (assumed yes, transcript parse as fallback).

### Task T1.5: Screen detection and long waits

**Ask the user before this step**: it adds the logging hook to `~/.claude/settings.json` for a few minutes,
because Agent SDK runs only load settings-file hooks. Back up the file first and restore it afterwards.

Add the `PreToolUse` and `Stop` entries from `settings-log.json` to the user settings. Then:
1. In an interactive session, start a helper. Record `CLAUDE_CODE_ENTRYPOINT`.
2. Run `claude -p "use a helper to list files"` in the scratch folder. Record it.
3. Run a second-opinion deep job that makes Claude Code use a helper (Tier 2, e.g. `deep_second_opinion` on a
   small question). Record it. Check its environment did not inherit the interactive session's value.
4. Restore the user settings file.

Decision **[confirm in T1.5]**: the rule in `src/screen.ts` (assumed "only `CLAUDE_CODE_ENTRYPOINT=cli`
counts as a screen"). Also prove the hook time limit can exceed 10 minutes: copy to `settings-s5.json` with
`"env": { "SPIKE_SLEEP_MS": "650000" }`, start one helper, and confirm the log line shows ~650 s and the hook
was not killed (run this one in the background while doing other tests).

### Task T1.6: Can a helper tab message the starting session?

1. Open session A in Windows Terminal in the scratch folder with permission mode default. Do not name it.
2. Open session B with `wt -w va-test new-tab pwsh -NoProfile -Command "claude --settings <file>"`, where
   `<file>` sets `"permissions": { "allow": ["SendMessage", "ListAgents"] }`. Strip `CLAUDE_CODE_*` variables
   first if you start it from inside a Claude session (see multi-manager `launchEnv`).
3. In B: "Use ListAgents, find the session whose id is <A's session id from A's log line>, and SendMessage it
   'hello from B'." Record: can B find A by id? Does A receive it without an approval prompt? Is A woken if idle?
4. Repeat with A named (`/rename parent-test`) and with A in auto mode.

Decision **[confirm in T1.6]**: how the answer catcher's delivery instruction names the target
(`deliverInstruction` in `src/catcher.ts`). If messages to the starting session are held for approval in
default mode, record it: the design accepted copying the starting session's mode, so tell the user this
limitation at the decision gate.

### Task T1.7: Can a tab show "NEEDS YOU"?

Add a `Notification` hook (matcher `permission_prompt`) running a tiny script that writes
`\x1b]0;NEEDS YOU - test\x07` to `\\.\CONOUT$` (open with `fs.openSync('\\\\.\\CONOUT$', 'w')`). Try with a
Terminal profile that has `"suppressApplicationTitle": false`, then `true`. Record whether the tab title changes
and whether Claude Code overwrites it. Decision: build T5.1, or drop the marker (then the Terminal profile in
T3.2 sets `"bellStyle": ["window", "taskbar"]` so Claude Code's own bell flags the tab instead; check the
bell indicator appears).

### Task T1.8: Passing the task and flags into a tab

Using a throwaway script that calls `wrapperScript()` and `tabCommand()` from T2.5 (do T2.5 first, or inline a
copy), open tabs that run `claude` with:
1. A 20 000-character prompt file containing newlines, `"double quotes"`, `'single quotes'`, `;`, `$dollar`
   and `ünïcode`. Ask the helper to echo its first and last lines. Record whether it arrived intact.
   If not, switch to the fallback: the prompt passed is "Read your task from <prompt file> and do it.", and
   `helperSettings` adds `Read(<helpers folder>/**)` to `permissions.allow`.
2. `--agent Explore`, `--agent orchestrator-supaconductor:loop-executor`, `--agent general-purpose`. Record which
   are accepted. **[confirm in T1.8]** the `GENERIC_TYPES` list in `src/tab.ts`.
3. `--resume <live session id> --fork-session`. Record whether the tab gets the conversation so far.
4. `--permission-mode` with each value logged in T1.4.

### Task T1.9: Does a detached watcher outlive the hook?

From a `Stop` hook, start `node -e "setTimeout(()=>require('fs').writeFileSync('C:/dev/va-scratch/alive.txt','yes'),90000)"`
with `spawn(process.execPath, [...], { detached: true, stdio: 'ignore', windowsHide: true }).unref()`. Wait 2 minutes.
PASS if `alive.txt` exists. If not, record it; T4.2's idle closer then runs inside the tab's PowerShell script
instead (a `Start-Job` loop before `& claude`).

### Task T1.10: Decision gate

**Step 1:** Fill in the decision line for every test in `spike/results.md`.
**Step 2:** Edit every **[confirm in T1.x]** spot in this plan (and any code already written) to match.
**Step 3:** Show the user a short summary of the decisions and any limitation found (especially T1.3 and
T1.6). Wait for their go before Phase 3.
**Step 4: Commit** `spike/` (not logs) and the plan edits: `git commit -m "docs: record proving test results"`.

---

## Phase 2: Building blocks (pure logic, test first)

For every task: write the test file, run `npm test` and see it fail, write the module, run `npm run check`,
commit with the message given.

### Task T2.1: Shared helpers and file locations

**Files:** Create `src/util.ts`, `src/paths.ts`, `test/paths.test.ts`. Delete `test/smoke.test.ts`.

**Test `test/paths.test.ts`**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { dataDir, helperFiles, logPath } from '../src/paths.ts';

test('data folder sits under LOCALAPPDATA', () => {
  assert.equal(dataDir({ LOCALAPPDATA: 'C:\\L' }), join('C:\\L', 'visible-agents'));
});

test('log sits in the data folder', () => {
  assert.equal(logPath({ LOCALAPPDATA: 'C:\\L' }), join('C:\\L', 'visible-agents', 'gatekeeper.log'));
});

test('each helper gets its own folder of files', () => {
  const files = helperFiles({ LOCALAPPDATA: 'C:\\L' }, 'review-3f2a');
  assert.equal(files.dir, join('C:\\L', 'visible-agents', 'helpers', 'review-3f2a'));
  assert.equal(files.answer, join(files.dir, 'answer.md'));
  assert.equal(files.deliver, join(files.dir, 'deliver-by-message'));
});
```

**`src/util.ts`**

```ts
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function str(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}
```

**`src/paths.ts`**

```ts
import { homedir } from 'node:os';
import { join } from 'node:path';

export type Env = Record<string, string | undefined>;

/** Where visible-agents keeps its files: %LOCALAPPDATA%\visible-agents. */
export function dataDir(env: Env): string {
  return join(env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'visible-agents');
}

/** One JSON line per gatekeeper decision. */
export function logPath(env: Env): string {
  return join(dataDir(env), 'gatekeeper.log');
}

export interface HelperFiles {
  dir: string;
  /** Extra settings passed to the helper's claude with --settings. */
  settings: string;
  /** The helper's task, read by the tab script. */
  prompt: string;
  /** The helper rule, passed with --append-system-prompt-file. */
  rule: string;
  /** Written by the tab script: its own process id. */
  wrapperPid: string;
  /** Written by the tab script when claude ends. */
  exit: string;
  /** Written by the answer catcher: the helper's first finished reply. */
  answer: string;
  /** Written by the helper's hooks: busy or idle, and since when. */
  activity: string;
  /** Present when the answer must be sent as a message (background request, or the wait limit passed). */
  deliver: string;
}

export function helperFiles(env: Env, id: string): HelperFiles {
  const dir = join(dataDir(env), 'helpers', id);
  return {
    dir,
    settings: join(dir, 'settings.json'),
    prompt: join(dir, 'prompt.md'),
    rule: join(dir, 'rule.md'),
    wrapperPid: join(dir, 'wrapper.pid'),
    exit: join(dir, 'exit.json'),
    answer: join(dir, 'answer.md'),
    activity: join(dir, 'activity.json'),
    deliver: join(dir, 'deliver-by-message'),
  };
}
```

Commit: `feat: add file locations`

### Task T2.2: Screen detection

**Files:** Create `src/screen.ts`, `test/screen.test.ts`. Rule **[confirm in T1.5]**.

**Test**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkScreen } from '../src/screen.ts';

test('interactive terminal session has a screen', () => {
  assert.equal(checkScreen({ CLAUDE_CODE_ENTRYPOINT: 'cli' }, 'win32').screen, true);
});

test('Agent SDK run has no screen', () => {
  const result = checkScreen({ CLAUDE_CODE_ENTRYPOINT: 'sdk-ts' }, 'win32');
  assert.equal(result.screen, false);
  assert.match(result.why, /sdk-ts/);
});

test('missing entry point counts as no screen', () => {
  assert.equal(checkScreen({}, 'win32').screen, false);
});

test('not Windows means no tabs', () => {
  assert.equal(checkScreen({ CLAUDE_CODE_ENTRYPOINT: 'cli' }, 'linux').screen, false);
});

test('VISIBLE_AGENTS=off switches it off', () => {
  assert.equal(checkScreen({ CLAUDE_CODE_ENTRYPOINT: 'cli', VISIBLE_AGENTS: 'off' }, 'win32').screen, false);
});
```

**`src/screen.ts`**

```ts
import type { Env } from './paths.ts';

export interface ScreenCheck {
  screen: boolean;
  why: string;
}

/**
 * Is someone watching a terminal, so a helper can open as a visible tab? Only interactive terminal sessions
 * have CLAUDE_CODE_ENTRYPOINT=cli; Agent SDK runs (second-opinion's deeper jobs) and -p runs have another
 * value (proving test T1.5). VA_HELPER_ID is deliberately not used: SDK runs started inside a helper tab
 * inherit it.
 */
export function checkScreen(env: Env, platform: string): ScreenCheck {
  if (env.VISIBLE_AGENTS === 'off') return { screen: false, why: 'switched off with VISIBLE_AGENTS=off' };
  if (platform !== 'win32') return { screen: false, why: `platform ${platform} is not Windows` };
  const entry = env.CLAUDE_CODE_ENTRYPOINT;
  if (entry !== 'cli') return { screen: false, why: `entry point is ${entry ?? 'unset'}, not an interactive terminal` };
  return { screen: true, why: 'interactive terminal session' };
}
```

Commit: `feat: decide when a helper can open as a tab`

### Task T2.3: Helper and window names

**Files:** Create `src/naming.ts`, `test/naming.test.ts`.

**Test**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { helperId, windowName } from '../src/naming.ts';

test('helper name is the first four words of its task plus a random tail', () => {
  assert.equal(helperId('Review the login page changes!', () => '3f2a'), 'review-the-login-page-3f2a');
});

test('empty task falls back to "helper"', () => {
  assert.equal(helperId('  ***  ', () => '3f2a'), 'helper-3f2a');
});

test('long words are trimmed to 40 characters before the tail', () => {
  const id = helperId('a'.repeat(60), () => '3f2a');
  assert.equal(id, `${'a'.repeat(40)}-3f2a`);
});

test('window name comes from the first block of the top-level session id', () => {
  assert.equal(windowName('b19329fd-cedb-4440-b02a-a09b974b9c89'), 'va-b19329fd');
});
```

**`src/naming.ts`**

```ts
export function slug(text: string, maxWords = 4): string {
  const words = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').split('-').filter((word) => word !== '');
  const joined = words.slice(0, maxWords).join('-').slice(0, 40).replace(/-+$/, '');
  return joined === '' ? 'helper' : joined;
}

/** The helper's session name and tab title, e.g. review-the-login-page-3f2a. */
export function helperId(description: string, random: () => string): string {
  return `${slug(description)}-${random()}`;
}

/** One Windows Terminal window per top-level session; nested helpers reuse it. */
export function windowName(rootSessionId: string): string {
  return `va-${slug(rootSessionId, 1).slice(0, 8)}`;
}
```

Commit: `feat: name helpers and windows`

### Task T2.4: Reading the hook input

**Files:** Create `src/hook-input.ts`, `test/hook-input.test.ts`. Field names **[confirm in T1.4]**.

**Test**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAgentCall } from '../src/hook-input.ts';

const base = {
  session_id: 'b19329fd-cedb', transcript_path: 'C:\\t.jsonl', cwd: 'C:\\proj', permission_mode: 'auto',
  hook_event_name: 'PreToolUse', tool_name: 'Agent',
  tool_input: { prompt: 'Check the login page', description: 'Check login', subagent_type: 'Explore', model: 'sonnet' },
};

test('reads an Agent call', () => {
  assert.deepEqual(parseAgentCall(JSON.stringify(base)), {
    sessionId: 'b19329fd-cedb', transcriptPath: 'C:\\t.jsonl', cwd: 'C:\\proj', permissionMode: 'auto',
    prompt: 'Check the login page', description: 'Check login', subagentType: 'Explore', model: 'sonnet',
    teamSpawn: false, background: false,
  });
});

test('old Task name is accepted', () => {
  assert.notEqual(parseAgentCall(JSON.stringify({ ...base, tool_name: 'Task' })), null);
});

test('background flag is read', () => {
  const call = parseAgentCall(JSON.stringify({ ...base, tool_input: { ...base.tool_input, run_in_background: true } }));
  assert.equal(call?.background, true);
});

test('teammate spawn is marked', () => {
  const call = parseAgentCall(JSON.stringify({ ...base, tool_input: { ...base.tool_input, team_name: 'core' } }));
  assert.equal(call?.teamSpawn, true);
});

test('other tools, broken JSON and missing prompt give null', () => {
  assert.equal(parseAgentCall(JSON.stringify({ ...base, tool_name: 'Bash' })), null);
  assert.equal(parseAgentCall('{not json'), null);
  assert.equal(parseAgentCall(JSON.stringify({ ...base, tool_input: { description: 'x' } })), null);
});

test('missing description falls back to "helper"', () => {
  const call = parseAgentCall(JSON.stringify({ ...base, tool_input: { prompt: 'p' } }));
  assert.equal(call?.description, 'helper');
  assert.equal(call?.subagentType, undefined);
});
```

**`src/hook-input.ts`**

```ts
import { isRecord, str } from './util.ts';

export interface AgentCall {
  sessionId: string;
  transcriptPath: string;
  cwd: string;
  permissionMode: string | undefined;
  prompt: string;
  description: string;
  subagentType: string | undefined;
  model: string | undefined;
  /** Agent-team teammate: left to the built-in teams feature. */
  teamSpawn: boolean;
  background: boolean;
}

/** Proving test T1.4 confirmed which field marks a background request; change this and its test together. */
export function isBackground(toolInput: Record<string, unknown>): boolean {
  return toolInput.run_in_background === true;
}

export function parseAgentCall(raw: string): AgentCall | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  const toolName = data.tool_name;
  const input = data.tool_input;
  const sessionId = str(data.session_id);
  const cwd = str(data.cwd);
  if ((toolName !== 'Agent' && toolName !== 'Task') || !isRecord(input) || sessionId === undefined || cwd === undefined) return null;
  const prompt = input.prompt;
  if (typeof prompt !== 'string' || prompt === '') return null;
  return {
    sessionId,
    transcriptPath: str(data.transcript_path) ?? '',
    cwd,
    permissionMode: str(data.permission_mode),
    prompt,
    description: str(input.description) ?? 'helper',
    subagentType: str(input.subagent_type),
    model: str(input.model),
    teamSpawn: str(input.team_name) !== undefined,
    background: isBackground(input),
  };
}
```

Commit: `feat: read Agent hook input`

### Task T2.5: Tab command

**Files:** Create `src/tab.ts`, `test/tab.test.ts`. `GENERIC_TYPES` and flags **[confirm in T1.8]**.

**Test**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claudeArgs, escapeForWt, psQuote, tabCommand, wrapperScript, WT_PROFILE } from '../src/tab.ts';
import { helperFiles } from '../src/paths.ts';
import type { AgentCall } from '../src/hook-input.ts';

const files = helperFiles({ LOCALAPPDATA: 'C:\\L' }, 'check-login-3f2a');
const call: AgentCall = {
  sessionId: 'b19329fd-cedb', transcriptPath: '', cwd: 'C:\\proj', permissionMode: 'auto', prompt: 'p',
  description: 'Check login', subagentType: 'Explore', model: 'sonnet', teamSpawn: false, background: false,
};

test('claude gets name, helper type, model, permission mode, settings and rule', () => {
  assert.deepEqual(claudeArgs(call, 'check-login-3f2a', files), [
    '-n', 'check-login-3f2a', '--agent', 'Explore', '--model', 'sonnet', '--permission-mode', 'auto',
    '--settings', files.settings, '--append-system-prompt-file', files.rule,
  ]);
});

test('general-purpose helper runs plain claude', () => {
  const args = claudeArgs({ ...call, subagentType: 'general-purpose', model: undefined, permissionMode: undefined }, 'x', files);
  assert.deepEqual(args, ['-n', 'x', '--settings', files.settings, '--append-system-prompt-file', files.rule]);
});

test('fork helper continues a copy of the starting conversation', () => {
  const args = claudeArgs({ ...call, subagentType: 'fork' }, 'x', files);
  assert.deepEqual(args.slice(0, 5), ['-n', 'x', '--resume', 'b19329fd-cedb', '--fork-session']);
});

test('PowerShell quoting doubles single quotes, curly ones too', () => {
  assert.equal(psQuote("it's"), "'it''s'");
  assert.equal(psQuote('it’s'), "'it’’s'");
});

test('semicolons are escaped for wt.exe', () => {
  assert.equal(escapeForWt('a;b'), 'a\\;b');
});

test('tab script records its pid, strips Claude variables, reads the task file and records the exit', () => {
  const script = wrapperScript('x', "C:\\o'brien", files, ['-n', 'x']);
  assert.match(script, /wrapper\.pid/);
  assert.match(script, /CLAUDE_CODE_\*/);
  assert.match(script, /Set-Location -LiteralPath 'C:\\o''brien'/);
  assert.match(script, /ReadAllText\('.*prompt\.md'\)/);
  assert.match(script, /& claude '-n' 'x' \$vaPrompt/);
  assert.match(script, /exit\.json/);
});

test('tab command opens a named tab in the named window with the encoded script', () => {
  const command = tabCommand('wt.exe', 'va-b19329fd', 'check;login', 'C:\\proj', 'echo hi');
  assert.equal(command.file, 'wt.exe');
  assert.deepEqual(command.args.slice(0, 10), [
    '-w', 'va-b19329fd', 'new-tab', '--profile', WT_PROFILE, '--title', 'check\\;login', '-d', 'C:\\proj', 'pwsh',
  ]);
  const encoded = command.args.at(-1) ?? '';
  assert.equal(Buffer.from(encoded, 'base64').toString('utf16le'), 'echo hi');
});
```

**`src/tab.ts`**

```ts
import type { AgentCall } from './hook-input.ts';
import type { HelperFiles } from './paths.ts';

export interface Command {
  file: string;
  args: string[];
}

export const WT_PROFILE = 'Visible Agents';
export const PWSH_ARGS = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand'] as const;

/** Helper types that mean "plain Claude"; anything else is passed as --agent (proving test T1.8). */
const GENERIC_TYPES = new Set(['general-purpose', 'claude']);

/** A PowerShell single-quoted literal. PowerShell also ends a string at curly single quotes, so those are doubled too. */
export function psQuote(text: string): string {
  return `'${text.replace(/['‘’‚‛]/g, '$&$&')}'`;
}

/** wt.exe treats an unescaped ';' as a separator between its own commands. */
export function escapeForWt(arg: string): string {
  return arg.replace(/;/g, '\\;');
}

/** pwsh -EncodedCommand takes base64 of UTF-16LE; survives spaces, brackets and wt's ';'. */
export function encodeCommand(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

/** Arguments after `claude`. The task itself is added by the tab script from the prompt file. */
export function claudeArgs(call: AgentCall, id: string, files: HelperFiles): string[] {
  const args = ['-n', id];
  if (call.subagentType === 'fork') args.push('--resume', call.sessionId, '--fork-session');
  else if (call.subagentType !== undefined && !GENERIC_TYPES.has(call.subagentType)) args.push('--agent', call.subagentType);
  if (call.model !== undefined) args.push('--model', call.model);
  if (call.permissionMode !== undefined) args.push('--permission-mode', call.permissionMode);
  args.push('--settings', files.settings, '--append-system-prompt-file', files.rule);
  return args;
}

/** A tab that inherits the caller's Claude Code variables never registers for messaging (multi-manager spike). */
const STRIP_ENV = `Get-ChildItem env: | Where-Object { $_.Name -eq 'CLAUDECODE' -or $_.Name -eq 'CLAUDE_PID' -or ($_.Name -like 'CLAUDE_CODE_*' -and $_.Name -ne 'CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS') } | ForEach-Object { Remove-Item -LiteralPath "env:$($_.Name)" }`;

/** The PowerShell script each helper tab runs. */
export function wrapperScript(id: string, cwd: string, files: HelperFiles, args: string[]): string {
  return [
    `# visible-agents helper ${id}`,
    `$ErrorActionPreference = 'Continue'`,
    // Windows Terminal re-hosts the tab, so the gatekeeper never learns this pid: record it here.
    `[IO.File]::WriteAllText(${psQuote(files.wrapperPid)}, "$PID")`,
    STRIP_ENV,
    `Set-Location -LiteralPath ${psQuote(cwd)}`,
    `$vaPrompt = [IO.File]::ReadAllText(${psQuote(files.prompt)})`,
    `& claude ${args.map(psQuote).join(' ')} $vaPrompt`,
    `$vaCode = if ($null -eq $LASTEXITCODE) { 0 } else { $LASTEXITCODE }`,
    `[IO.File]::WriteAllText(${psQuote(files.exit)}, (ConvertTo-Json -Compress @{ code = $vaCode }))`,
    `exit $vaCode`,
    '',
  ].join('\n');
}

export function tabCommand(wtPath: string, window: string, title: string, cwd: string, script: string): Command {
  const tab = ['-w', window, 'new-tab', '--profile', WT_PROFILE, '--title', title, '-d', cwd].map(escapeForWt);
  return { file: wtPath, args: [...tab, 'pwsh', ...PWSH_ARGS, encodeCommand(script)] };
}
```

Commit: `feat: build the helper tab command`

### Task T2.6: Helper setup files and messages to Claude

**Files:** Create `src/setup.ts`, `src/reasons.ts`, `test/setup.test.ts`, `test/reasons.test.ts`.

**Tests**

```ts
// test/setup.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HELPER_RULE, helperSettings } from '../src/setup.ts';

test('helper settings carry its identity and allow messaging', () => {
  const settings = JSON.parse(helperSettings({ id: 'x-3f2a', root: 'root-id', parentSessionId: 'parent-id' }));
  assert.deepEqual(settings.env, { VA_HELPER_ID: 'x-3f2a', VA_ROOT: 'root-id', VA_PARENT_SESSION: 'parent-id' });
  assert.deepEqual(settings.permissions.allow, ['SendMessage', 'ListAgents']);
});

test('helper rule says the first reply is the answer', () => {
  assert.match(HELPER_RULE, /first finished reply/);
});
```

```ts
// test/reasons.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerReason, closedReason, fallbackWarning, startedReason, timeoutReason } from '../src/reasons.ts';

test('answer reason names the tab, forbids a retry and carries the answer last', () => {
  const reason = answerReason('sum-check-3f2a', 'The sum is 42.');
  assert.match(reason, /"sum-check-3f2a"/);
  assert.match(reason, /Do not start the helper again/);
  assert.ok(reason.endsWith('The sum is 42.'));
});

test('other reasons name the helper', () => {
  for (const reason of [startedReason('h-1'), timeoutReason('h-1', 60), closedReason('h-1')]) assert.match(reason, /"h-1"/);
  assert.match(timeoutReason('h-1', 60), /60 minutes/);
  assert.match(fallbackWarning('wt.exe missing'), /wt\.exe missing/);
});
```

**`src/setup.ts`**

```ts
export const HELPER_RULE = [
  'You are a visible helper: another Claude Code session started you in this Windows Terminal tab instead of a hidden subagent.',
  'The person can watch this tab and may type into it.',
  "Your first finished reply is handed back to the session that started you as your result, exactly like a subagent's final report.",
  'Make that reply complete and self-contained. Do not end it with a question unless you cannot continue without an answer.',
  '',
].join('\n');

export interface HelperIdentity {
  id: string;
  /** Session id of the top-level session; picks the Terminal window for nested helpers. */
  root: string;
  /** Session id of the session that started this helper; where a message answer goes. */
  parentSessionId: string;
}

export function helperSettings(who: HelperIdentity): string {
  const settings = {
    env: { VA_HELPER_ID: who.id, VA_ROOT: who.root, VA_PARENT_SESSION: who.parentSessionId },
    // Lets a helper deliver a message answer without stopping to ask (proving test T1.6).
    permissions: { allow: ['SendMessage', 'ListAgents'] },
  };
  return `${JSON.stringify(settings, null, 2)}\n`;
}
```

**`src/reasons.ts`** (wording **[confirm in T1.3]**)

```ts
export function answerReason(id: string, answer: string): string {
  return [
    `This helper did not run hidden. It ran as a visible Claude Code session in a Windows Terminal tab named "${id}", and it has finished.`,
    "Its answer is below. Treat it as this helper's result. Do not start the helper again.",
    `For follow-up questions, message the session named "${id}" with SendMessage.`,
    '',
    `--- answer from ${id} ---`,
    answer,
  ].join('\n');
}

export function startedReason(id: string): string {
  return `This helper did not run hidden. It started as a visible Claude Code session in a Windows Terminal tab named "${id}" and is working now. Do not start it again. Its answer will arrive as a message from that session; carry on meanwhile.`;
}

export function timeoutReason(id: string, minutes: number): string {
  return `The visible helper "${id}" is still working in its Windows Terminal tab after ${minutes} minutes. Do not start it again. Its answer will arrive as a message from that session.`;
}

export function closedReason(id: string): string {
  return `The visible helper "${id}" closed before giving an answer (it crashed or its tab was closed). Decide whether to start a new helper for this task or carry on without it.`;
}

export function fallbackWarning(why: string): string {
  return `visible-agents: could not open a tab for this helper (${why}), so it runs hidden as usual.`;
}
```

Commit: `feat: add helper setup files and messages to Claude`

### Task T2.7: Waiting for the answer

**Files:** Create `src/wait.ts`, `test/wait.test.ts`.

**Test**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waitForHelper, type WaitDeps } from '../src/wait.ts';

const limits = { limitMs: 5_000, startGraceMs: 1_000, pollMs: 500 };

function fake(over: Partial<WaitDeps> = {}): WaitDeps {
  let t = 0;
  return {
    readAnswer: () => null,
    hasExited: () => false,
    wrapperAlive: () => true,
    now: () => t,
    sleep: async (ms) => { t += ms; },
    ...over,
  };
}

test('returns the answer once it appears', async () => {
  let polls = 0;
  const outcome = await waitForHelper(fake({ readAnswer: () => (++polls >= 3 ? 'done' : null) }), limits);
  assert.deepEqual(outcome, { kind: 'answer', text: 'done' });
});

test('answer wins over a same-moment exit', async () => {
  const outcome = await waitForHelper(fake({ readAnswer: () => 'done', hasExited: () => true }), limits);
  assert.equal(outcome.kind, 'answer');
});

test('exit without answer means closed', async () => {
  assert.equal((await waitForHelper(fake({ hasExited: () => true }), limits)).kind, 'closed');
});

test('tab process gone means closed', async () => {
  assert.equal((await waitForHelper(fake({ wrapperAlive: () => false }), limits)).kind, 'closed');
});

test('tab that never records its pid means never-started after the grace period', async () => {
  assert.equal((await waitForHelper(fake({ wrapperAlive: () => null }), limits)).kind, 'never-started');
});

test('still working at the limit means timeout', async () => {
  assert.equal((await waitForHelper(fake(), limits)).kind, 'timeout');
});
```

**`src/wait.ts`**

```ts
export type WaitOutcome =
  | { kind: 'answer'; text: string }
  | { kind: 'closed' }
  | { kind: 'never-started' }
  | { kind: 'timeout' };

export interface WaitDeps {
  readAnswer: () => string | null;
  hasExited: () => boolean;
  /** null while the tab has not yet recorded its process id. */
  wrapperAlive: () => boolean | null;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

export interface WaitLimits {
  limitMs: number;
  startGraceMs: number;
  pollMs: number;
}

export const DEFAULT_LIMITS: WaitLimits = { limitMs: 60 * 60_000, startGraceMs: 30_000, pollMs: 500 };

export async function waitForHelper(deps: WaitDeps, limits: WaitLimits = DEFAULT_LIMITS): Promise<WaitOutcome> {
  const start = deps.now();
  for (;;) {
    const answer = deps.readAnswer();
    if (answer !== null) return { kind: 'answer', text: answer };
    if (deps.hasExited()) return { kind: 'closed' };
    const alive = deps.wrapperAlive();
    if (alive === false) return { kind: 'closed' };
    const elapsed = deps.now() - start;
    if (alive === null && elapsed >= limits.startGraceMs) return { kind: 'never-started' };
    if (elapsed >= limits.limitMs) return { kind: 'timeout' };
    await deps.sleep(limits.pollMs);
  }
}
```

Commit: `feat: wait for a helper's answer`

### Task T2.8: Last reply from a transcript

**Files:** Create `src/transcript.ts`, `test/transcript.test.ts`. (Fallback when `Stop` input lacks
`last_assistant_message`, **[confirm in T1.4]**.)

**Test**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastAssistantTextFrom } from '../src/transcript.ts';

const line = (o: unknown) => JSON.stringify(o);

test('takes the text of the last assistant entry that has text', () => {
  const jsonl = [
    line({ type: 'assistant', message: { content: [{ type: 'text', text: 'first' }] } }),
    line({ type: 'user', message: { content: 'hi' } }),
    line({ type: 'assistant', message: { content: [{ type: 'text', text: 'part 1' }, { type: 'tool_use', name: 'x' }, { type: 'text', text: 'part 2' }] } }),
    line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'y' }] } }),
    'not json',
    '',
  ].join('\n');
  assert.equal(lastAssistantTextFrom(jsonl), 'part 1\npart 2');
});

test('no assistant text gives null', () => {
  assert.equal(lastAssistantTextFrom(line({ type: 'user', message: { content: 'hi' } })), null);
});
```

**`src/transcript.ts`**

```ts
import { isRecord } from './util.ts';

export function lastAssistantTextFrom(jsonl: string): string | null {
  const lines = jsonl.split('\n').filter((line) => line.trim() !== '');
  for (let i = lines.length - 1; i >= 0; i--) {
    let entry: unknown;
    try {
      entry = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (!isRecord(entry) || entry.type !== 'assistant' || !isRecord(entry.message)) continue;
    const content = entry.message.content;
    if (!Array.isArray(content)) continue;
    const texts = content.flatMap((block) => (isRecord(block) && block.type === 'text' && typeof block.text === 'string' ? [block.text] : []));
    if (texts.length > 0) return texts.join('\n');
  }
  return null;
}
```

Commit: `feat: read the last reply from a transcript`

### Task T2.9: Idle rule

**Files:** Create `src/idle.ts`, `test/idle.test.ts`.

**Test**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDLE_MS, parseActivity, shouldClose } from '../src/idle.ts';

test('closes when idle for 10 minutes', () => {
  assert.equal(shouldClose({ busy: false, at: 0 }, IDLE_MS), true);
  assert.equal(shouldClose({ busy: false, at: 0 }, IDLE_MS - 1), false);
});

test('never closes while busy', () => {
  assert.equal(shouldClose({ busy: true, at: 0 }, IDLE_MS * 5), false);
});

test('unknown activity never closes', () => {
  assert.equal(shouldClose(null, IDLE_MS * 5), false);
});

test('reads activity files, rejects junk', () => {
  assert.deepEqual(parseActivity('{"busy":false,"at":5}'), { busy: false, at: 5 });
  assert.equal(parseActivity('{"busy":"no"}'), null);
  assert.equal(parseActivity('junk'), null);
  assert.equal(parseActivity(null), null);
});
```

**`src/idle.ts`**

```ts
import { isRecord } from './util.ts';

export interface Activity {
  busy: boolean;
  at: number;
}

export const IDLE_MS = 10 * 60_000;

export function parseActivity(text: string | null): Activity | null {
  if (text === null) return null;
  try {
    const data: unknown = JSON.parse(text);
    if (isRecord(data) && typeof data.busy === 'boolean' && typeof data.at === 'number') return { busy: data.busy, at: data.at };
  } catch {
    // fall through
  }
  return null;
}

export function shouldClose(activity: Activity | null, now: number, idleMs = IDLE_MS): boolean {
  return activity !== null && !activity.busy && now - activity.at >= idleMs;
}
```

Commit: `feat: add the idle rule`

---

## Phase 3: Gatekeeper

### Task T3.1: Gatekeeper logic

**Files:** Create `src/gatekeeper.ts`, `test/gatekeeper.test.ts`.

**Test**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runGatekeeper, type GatekeeperDeps, type LogEntry } from '../src/gatekeeper.ts';
import { helperFiles } from '../src/paths.ts';
import type { Command } from '../src/tab.ts';

function input(toolOver: Record<string, unknown> = {}): string {
  return JSON.stringify({
    session_id: 'b19329fd-cedb-4440', transcript_path: 'C:\\t.jsonl', cwd: 'C:\\proj', permission_mode: 'auto',
    hook_event_name: 'PreToolUse', tool_name: 'Agent',
    tool_input: { prompt: 'Check the login page', description: 'Check login', subagent_type: 'Explore', ...toolOver },
  });
}

function fakeDeps(over: Partial<GatekeeperDeps> = {}) {
  const written = new Map<string, string>();
  const opened: Command[] = [];
  const logs: LogEntry[] = [];
  let waited = 0;
  const deps: GatekeeperDeps = {
    env: { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'cli' },
    platform: 'win32',
    wtPath: 'wt.exe',
    random: () => '3f2a',
    writeFile: (path, content) => { written.set(path, content); },
    openTab: async (command) => { opened.push(command); },
    waitFor: async () => { waited++; return { kind: 'answer', text: 'All good.' }; },
    log: (entry) => { logs.push(entry); },
    ...over,
  };
  return { deps, written, opened, logs, waited: () => waited };
}

const files = helperFiles({ LOCALAPPDATA: 'C:\\L' }, 'check-login-3f2a');
const reasonOf = (output: unknown) =>
  (output as { hookSpecificOutput: { permissionDecisionReason: string } }).hookSpecificOutput.permissionDecisionReason;

test('no screen: steps aside and logs why', async () => {
  const f = fakeDeps({ env: { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'sdk-ts' } });
  assert.equal(await runGatekeeper(input(), f.deps), null);
  assert.equal(f.opened.length, 0);
  assert.equal(f.logs[0].decision, 'step-aside');
});

test('unreadable input and teammates: steps aside', async () => {
  const f = fakeDeps();
  assert.equal(await runGatekeeper('nope', f.deps), null);
  assert.equal(await runGatekeeper(input({ team_name: 'core' }), f.deps), null);
  assert.equal(f.opened.length, 0);
});

test('waiting request: opens a tab, writes the helper files, returns the answer as a denial', async () => {
  const f = fakeDeps();
  const output = await runGatekeeper(input(), f.deps);
  assert.match(reasonOf(output), /check-login-3f2a/);
  assert.ok(reasonOf(output).endsWith('All good.'));
  assert.equal(f.opened.length, 1);
  assert.deepEqual(f.opened[0].args.slice(0, 2), ['-w', 'va-b19329fd']);
  assert.equal(f.written.get(files.prompt), 'Check the login page');
  assert.ok(f.written.has(files.settings));
  assert.ok(f.written.has(files.rule));
  assert.equal(f.written.has(files.deliver), false);
});

test('background request: returns at once and marks the answer for message delivery', async () => {
  const f = fakeDeps();
  const output = await runGatekeeper(input({ run_in_background: true }), f.deps);
  assert.match(reasonOf(output), /will arrive as a message/);
  assert.equal(f.waited(), 0);
  assert.ok(f.written.has(files.deliver));
});

test('nested helper opens in the top-level window', async () => {
  const f = fakeDeps({ env: { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'cli', VA_ROOT: 'aaaa1111-2222' } });
  await runGatekeeper(input(), f.deps);
  assert.deepEqual(f.opened[0].args.slice(0, 2), ['-w', 'va-aaaa1111']);
});

test('tab will not open: hidden helper runs, with a warning', async () => {
  const f = fakeDeps({ openTab: async () => { throw new Error('spawn wt.exe ENOENT'); } });
  const output = await runGatekeeper(input(), f.deps);
  assert.deepEqual(output, { systemMessage: 'visible-agents: could not open a tab for this helper (spawn wt.exe ENOENT), so it runs hidden as usual.' });
  assert.equal(f.logs.at(-1)?.decision, 'fallback');
});

test('tab never starts: hidden helper runs, with a warning', async () => {
  const f = fakeDeps({ waitFor: async () => ({ kind: 'never-started' }) });
  const output = await runGatekeeper(input(), f.deps);
  assert.ok('systemMessage' in (output ?? {}));
});

test('timeout: tells Claude the answer comes by message and marks it for delivery', async () => {
  const f = fakeDeps({ waitFor: async () => ({ kind: 'timeout' }) });
  const output = await runGatekeeper(input(), f.deps);
  assert.match(reasonOf(output), /60 minutes/);
  assert.ok(f.written.has(files.deliver));
});

test('closed before answering: tells Claude', async () => {
  const f = fakeDeps({ waitFor: async () => ({ kind: 'closed' }) });
  assert.match(reasonOf(await runGatekeeper(input(), f.deps)), /closed before giving an answer/);
});
```

**`src/gatekeeper.ts`**

```ts
import { parseAgentCall, type AgentCall } from './hook-input.ts';
import { helperId, windowName } from './naming.ts';
import { helperFiles, type Env, type HelperFiles } from './paths.ts';
import { answerReason, closedReason, fallbackWarning, startedReason, timeoutReason } from './reasons.ts';
import { checkScreen } from './screen.ts';
import { HELPER_RULE, helperSettings } from './setup.ts';
import { claudeArgs, tabCommand, wrapperScript, type Command } from './tab.ts';
import { DEFAULT_LIMITS, type WaitLimits, type WaitOutcome } from './wait.ts';

export type HookOutput =
  | { hookSpecificOutput: { hookEventName: 'PreToolUse'; permissionDecision: 'deny'; permissionDecisionReason: string } }
  | { systemMessage: string };

export interface LogEntry {
  decision: string;
  why: string;
  helper?: string;
}

export interface GatekeeperDeps {
  env: Env;
  platform: string;
  wtPath: string;
  random: () => string;
  /** Writes a file, creating its folder. */
  writeFile: (path: string, content: string) => void;
  openTab: (command: Command) => Promise<void>;
  waitFor: (files: HelperFiles, limits: WaitLimits) => Promise<WaitOutcome>;
  log: (entry: LogEntry) => void;
  limits?: WaitLimits;
}

function deny(reason: string): HookOutput {
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } };
}

async function launch(call: AgentCall, id: string, files: HelperFiles, deps: GatekeeperDeps): Promise<void> {
  const root = deps.env.VA_ROOT ?? call.sessionId;
  deps.writeFile(files.settings, helperSettings({ id, root, parentSessionId: call.sessionId }));
  deps.writeFile(files.prompt, call.prompt);
  deps.writeFile(files.rule, HELPER_RULE);
  if (call.background) deps.writeFile(files.deliver, '');
  const script = wrapperScript(id, call.cwd, files, claudeArgs(call, id, files));
  await deps.openTab(tabCommand(deps.wtPath, windowName(root), id, call.cwd, script));
}

/** Returns the hook's output, or null to let the hidden helper run as usual. */
export async function runGatekeeper(raw: string, deps: GatekeeperDeps): Promise<HookOutput | null> {
  const call = parseAgentCall(raw);
  if (call === null) {
    deps.log({ decision: 'step-aside', why: 'not a readable Agent call' });
    return null;
  }
  if (call.teamSpawn) {
    deps.log({ decision: 'step-aside', why: 'agent-team teammate' });
    return null;
  }
  const screen = checkScreen(deps.env, deps.platform);
  if (!screen.screen) {
    deps.log({ decision: 'step-aside', why: screen.why });
    return null;
  }

  const id = helperId(call.description, deps.random);
  const files = helperFiles(deps.env, id);
  try {
    await launch(call, id, files, deps);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    deps.log({ decision: 'fallback', why, helper: id });
    return { systemMessage: fallbackWarning(why) };
  }

  if (call.background) {
    deps.log({ decision: 'started-background', why: 'background request', helper: id });
    return deny(startedReason(id));
  }

  const limits = deps.limits ?? DEFAULT_LIMITS;
  const outcome = await deps.waitFor(files, limits);
  deps.log({ decision: `waited-${outcome.kind}`, why: 'waiting request', helper: id });
  switch (outcome.kind) {
    case 'answer':
      return deny(answerReason(id, outcome.text));
    case 'closed':
      return deny(closedReason(id));
    case 'timeout':
      deps.writeFile(files.deliver, '');
      return deny(timeoutReason(id, Math.round(limits.limitMs / 60_000)));
    case 'never-started':
      return { systemMessage: fallbackWarning('the tab did not start within 30 seconds') };
  }
}
```

Run `npm run check`. Expected: all gatekeeper tests pass. Commit: `feat: add gatekeeper logic`

### Task T3.2: Real-world actions and Terminal profile

**Files:** Create `src/real-deps.ts`, `src/terminal-profile.ts`, `test/terminal-profile.test.ts`,
`test/real-deps.test.ts`.

**Tests**

```ts
// test/terminal-profile.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureTerminalProfile, FRAGMENT } from '../src/terminal-profile.ts';

test('writes the profile once, then leaves it alone', () => {
  const env = { LOCALAPPDATA: mkdtempSync(join(tmpdir(), 'va-')) };
  const first = ensureTerminalProfile(env);
  assert.equal(first.written, true);
  assert.deepEqual(JSON.parse(readFileSync(first.path, 'utf8')), FRAGMENT);
  assert.equal(ensureTerminalProfile(env).written, false);
});
```

```ts
// test/real-deps.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchEnv, readPid, writeAtomic } from '../src/real-deps.ts';

test('launch environment drops the caller\'s Claude Code variables but keeps agent teams', () => {
  const env = launchEnv({ PATH: 'p', CLAUDECODE: '1', CLAUDE_PID: '9', CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1' });
  assert.deepEqual(env, { PATH: 'p', CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1' });
});

test('atomic write creates folders and the file', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'va-')), 'a', 'b.txt');
  writeAtomic(path, 'hi');
  assert.equal(readFileSync(path, 'utf8'), 'hi');
});

test('pid file reading rejects junk', () => {
  const dir = mkdtempSync(join(tmpdir(), 'va-'));
  writeAtomic(join(dir, 'good'), '1234\r\n');
  writeAtomic(join(dir, 'bad'), 'x');
  assert.equal(readPid(join(dir, 'good')), 1234);
  assert.equal(readPid(join(dir, 'bad')), null);
  assert.equal(readPid(join(dir, 'missing')), null);
});
```

**`src/terminal-profile.ts`** (bell setting **[confirm in T1.7]**)

```ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Env } from './paths.ts';
import { WT_PROFILE } from './tab.ts';

export const FRAGMENT = {
  profiles: [{
    name: WT_PROFILE,
    commandline: 'cmd.exe',
    closeOnExit: 'always',
    suppressApplicationTitle: true,
    bellStyle: ['window', 'taskbar'],
  }],
};

export function fragmentPath(env: Env): string {
  const base = env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local');
  return join(base, 'Microsoft', 'Windows Terminal', 'Fragments', 'visible-agents', 'visible-agents.json');
}

export function ensureTerminalProfile(env: Env): { path: string; written: boolean } {
  const path = fragmentPath(env);
  const content = `${JSON.stringify(FRAGMENT, null, 2)}\n`;
  try {
    if (readFileSync(path, 'utf8') === content) return { path, written: false };
  } catch {
    // not installed yet
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  return { path, written: true };
}
```

**`src/real-deps.ts`**

```ts
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { logPath, type Env, type HelperFiles } from './paths.ts';
import type { Command } from './tab.ts';
import { ensureTerminalProfile } from './terminal-profile.ts';
import { waitForHelper, type WaitLimits, type WaitOutcome } from './wait.ts';

export function writeFileMkdir(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

/** Write then rename, so a reader never sees half a file. */
export function writeAtomic(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, content);
  renameSync(tmp, path);
}

export function readOrNull(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

export function readPid(path: string): number | null {
  const text = readOrNull(path);
  const pid = text === null ? Number.NaN : Number.parseInt(text.trim(), 10);
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** The caller's Claude Code variables stop a new tab registering for messaging (multi-manager spike). */
export function launchEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => !/^(CLAUDECODE$|CLAUDE_CODE_|CLAUDE_PID$)/.test(key) || key === 'CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS'),
  );
}

export function openTab(command: Command): Promise<void> {
  ensureTerminalProfile(process.env);
  return new Promise((resolve, reject) => {
    // No windowsHide: on wt.exe it hides the new Terminal window too.
    const child = spawn(command.file, command.args, { detached: true, stdio: 'ignore', env: launchEnv(process.env) });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

export function waitForFiles(files: HelperFiles, limits: WaitLimits): Promise<WaitOutcome> {
  return waitForHelper({
    readAnswer: () => readOrNull(files.answer),
    hasExited: () => existsSync(files.exit),
    wrapperAlive: () => {
      const pid = readPid(files.wrapperPid);
      return pid === null ? null : isAlive(pid);
    },
    now: Date.now,
    sleep: async (ms) => { await delay(ms); },
  }, limits);
}

export function appendLog(env: Env, entry: object): void {
  const path = logPath(env);
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
}

/** Starts the idle closer for one helper, detached so it outlives the hook (proving test T1.9). */
export function startIdleWatcher(id: string): void {
  const script = join(import.meta.dirname, '..', 'scripts', 'idle-watcher.ts');
  spawn(process.execPath, [script, id], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}
```

Commit: `feat: add real-world actions and Terminal profile`

### Task T3.3: Gatekeeper hook script and registration

**Files:** Create `scripts/gatekeeper-hook.ts`, `test/hooks-config.test.ts`. Modify `hooks/hooks.json`.

**Test `test/hooks-config.test.ts`** (grows in T4.2)

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const config = JSON.parse(readFileSync(join(root, 'hooks', 'hooks.json'), 'utf8'));

function scriptsFor(event: string): string[] {
  return (config.hooks[event] ?? []).flatMap((group: { hooks: { args: string[] }[] }) => group.hooks.map((hook) => hook.args[0]));
}

test('gatekeeper runs on Agent and Task with a time limit above the 60-minute wait', () => {
  const group = config.hooks.PreToolUse[0];
  assert.equal(group.matcher, 'Agent|Task');
  assert.ok(group.hooks[0].timeout > 3600);
});

test('every hook script exists', () => {
  for (const event of Object.keys(config.hooks)) {
    for (const script of scriptsFor(event)) {
      assert.ok(existsSync(script.replace('${CLAUDE_PLUGIN_ROOT}', root)), script);
    }
  }
});
```

**`hooks/hooks.json`**

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Agent|Task",
        "hooks": [
          { "type": "command", "command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/scripts/gatekeeper-hook.ts"], "timeout": 3700 }
        ]
      }
    ]
  }
}
```

**`scripts/gatekeeper-hook.ts`**

```ts
// PreToolUse hook on Agent: opens the helper as a visible tab (see src/gatekeeper.ts).
import { randomBytes } from 'node:crypto';
import { text } from 'node:stream/consumers';
import { runGatekeeper } from '../src/gatekeeper.ts';
import { appendLog, openTab, waitForFiles, writeFileMkdir } from '../src/real-deps.ts';

try {
  const output = await runGatekeeper(await text(process.stdin), {
    env: process.env,
    platform: process.platform,
    wtPath: 'wt.exe',
    random: () => randomBytes(2).toString('hex'),
    writeFile: writeFileMkdir,
    openTab,
    waitFor: waitForFiles,
    log: (entry) => appendLog(process.env, entry),
  });
  if (output !== null) process.stdout.write(JSON.stringify(output));
} catch (error) {
  // Never leave the session stuck: any failure means the hidden helper runs as usual.
  try {
    appendLog(process.env, { decision: 'error', why: error instanceof Error ? error.stack ?? error.message : String(error) });
  } catch {
    // nothing more we can do
  }
}
```

**Manual check:** in `C:\dev\va-scratch` run `claude --plugin-dir C:\dev\visible-agents`, ask "use a helper to
list the files here and say how many there are". Expected: a tab titled `list-the-files-here-xxxx` opens in a
new Windows Terminal window named `va-…`; the helper answers in it (the answer catcher does not exist yet, so
the starting session waits — press Esc to cancel after confirming the tab opened). Check
`%LOCALAPPDATA%\visible-agents\gatekeeper.log` has the decision.

Commit: `feat: register the gatekeeper hook`

---

## Phase 4: Answer catcher and idle closer

### Task T4.1: Answer catcher logic

**Files:** Create `src/catcher.ts`, `test/catcher.test.ts`. Delivery wording **[confirm in T1.6]**.

**Test**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordActivity, runCatcher, type CatcherDeps } from '../src/catcher.ts';
import { helperFiles } from '../src/paths.ts';

const env = { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'cli', VA_HELPER_ID: 'h-1', VA_PARENT_SESSION: 'parent-id' };
const files = helperFiles(env, 'h-1');

function fake(existing: string[] = []) {
  const written = new Map<string, string>();
  const present = new Set(existing);
  const watchers: string[] = [];
  const deps: CatcherDeps = {
    exists: (path) => present.has(path) || written.has(path),
    writeAtomic: (path, content) => { written.set(path, content); },
    lastAssistantText: () => 'from transcript',
    startIdleWatcher: (id) => { watchers.push(id); },
    now: () => 1000,
  };
  return { deps, written, watchers };
}

test('does nothing outside a helper, or in a screenless run inside one', () => {
  const f = fake();
  assert.equal(runCatcher({}, { LOCALAPPDATA: 'C:\\L', CLAUDE_CODE_ENTRYPOINT: 'cli' }, f.deps), null);
  assert.equal(runCatcher({}, { ...env, CLAUDE_CODE_ENTRYPOINT: 'sdk-ts' }, f.deps), null);
  assert.equal(f.written.size, 0);
});

test('first finished reply becomes the answer, marks idle and starts the idle closer', () => {
  const f = fake();
  assert.equal(runCatcher({ last_assistant_message: 'The sum is 42.' }, env, f.deps), null);
  assert.equal(f.written.get(files.answer), 'The sum is 42.');
  assert.deepEqual(JSON.parse(f.written.get(files.activity) ?? ''), { busy: false, at: 1000 });
  assert.deepEqual(f.watchers, ['h-1']);
});

test('falls back to the transcript when the reply is not in the input', () => {
  const f = fake();
  runCatcher({ transcript_path: 'C:\\t.jsonl' }, env, f.deps);
  assert.equal(f.written.get(files.answer), 'from transcript');
});

test('later replies only update activity', () => {
  const f = fake([files.answer]);
  runCatcher({ last_assistant_message: 'later' }, env, f.deps);
  assert.equal(f.written.has(files.answer), false);
  assert.ok(f.written.has(files.activity));
  assert.deepEqual(f.watchers, []);
});

test('message delivery: blocks the stop once with an instruction to send the answer', () => {
  const f = fake([files.deliver]);
  const output = runCatcher({ last_assistant_message: 'x' }, env, f.deps);
  assert.equal(output?.decision, 'block');
  assert.match(output?.reason ?? '', /parent-id/);
  assert.equal(runCatcher({ last_assistant_message: 'x', stop_hook_active: true }, env, fake([files.deliver]).deps), null);
});

test('a typed prompt marks the helper busy', () => {
  const f = fake();
  recordActivity(env, f.deps);
  assert.deepEqual(JSON.parse(f.written.get(files.activity) ?? ''), { busy: true, at: 1000 });
});
```

**`src/catcher.ts`**

```ts
import { helperFiles, type Env } from './paths.ts';

export interface StopInput {
  transcript_path?: string;
  last_assistant_message?: string;
  stop_hook_active?: boolean;
}

export interface CatcherDeps {
  exists: (path: string) => boolean;
  writeAtomic: (path: string, content: string) => void;
  lastAssistantText: (transcriptPath: string) => string | null;
  startIdleWatcher: (id: string) => void;
  now: () => number;
}

export interface StopOutput {
  decision: 'block';
  reason: string;
}

/** Only the helper's own interactive session counts; screenless runs inside a helper inherit VA_HELPER_ID. */
function helperIdOf(env: Env): string | null {
  const id = env.VA_HELPER_ID;
  return id !== undefined && id !== '' && env.CLAUDE_CODE_ENTRYPOINT === 'cli' ? id : null;
}

export function deliverInstruction(parentSessionId: string): string {
  return [
    'Now deliver your answer: the session that started you is not waiting for it, so it must be sent as a message.',
    `Use ListAgents to find the session whose id is ${parentSessionId}, then SendMessage your complete answer above to it.`,
    'Send it once and do not change it.',
  ].join(' ');
}

/** Stop hook in a helper: saves the first finished reply as the answer. */
export function runCatcher(input: StopInput, env: Env, deps: CatcherDeps): StopOutput | null {
  const id = helperIdOf(env);
  if (id === null) return null;
  const files = helperFiles(env, id);
  deps.writeAtomic(files.activity, JSON.stringify({ busy: false, at: deps.now() }));
  if (deps.exists(files.answer)) return null;
  const fromTranscript = () => (input.transcript_path === undefined ? null : deps.lastAssistantText(input.transcript_path));
  deps.writeAtomic(files.answer, input.last_assistant_message ?? fromTranscript() ?? '');
  deps.startIdleWatcher(id);
  const parent = env.VA_PARENT_SESSION;
  if (deps.exists(files.deliver) && input.stop_hook_active !== true && parent !== undefined) {
    return { decision: 'block', reason: deliverInstruction(parent) };
  }
  return null;
}

/** UserPromptSubmit hook in a helper: the person typed something, so it is busy and the idle clock restarts. */
export function recordActivity(env: Env, deps: Pick<CatcherDeps, 'writeAtomic' | 'now'>): void {
  const id = helperIdOf(env);
  if (id === null) return;
  deps.writeAtomic(helperFiles(env, id).activity, JSON.stringify({ busy: true, at: deps.now() }));
}
```

Note: if the gatekeeper's wait limit passes while the helper is mid-reply, there is a small window where the
answer is written just before the deliver flag appears and is then never sent. Accepted (the answer is still in
the tab); record it in the README's known limits.

Commit: `feat: add the answer catcher`

### Task T4.2: Catcher, activity and idle-closer scripts

**Files:** Create `scripts/catcher-hook.ts`, `scripts/activity-hook.ts`, `scripts/idle-watcher.ts`.
Modify `hooks/hooks.json`, `test/hooks-config.test.ts`.

**Step 1: Add to `test/hooks-config.test.ts`**

```ts
test('helpers get an end-of-turn catcher and a prompt activity hook', () => {
  assert.deepEqual(scriptsFor('Stop'), ['${CLAUDE_PLUGIN_ROOT}/scripts/catcher-hook.ts']);
  assert.deepEqual(scriptsFor('UserPromptSubmit'), ['${CLAUDE_PLUGIN_ROOT}/scripts/activity-hook.ts']);
});
```

Run `npm test`. Expected: FAIL (no Stop entry).

**Step 2: Add to `hooks/hooks.json`** (alongside `PreToolUse`)

```json
"Stop": [
  { "hooks": [ { "type": "command", "command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/scripts/catcher-hook.ts"], "timeout": 15 } ] }
],
"UserPromptSubmit": [
  { "hooks": [ { "type": "command", "command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/scripts/activity-hook.ts"], "timeout": 5 } ] }
]
```

**Step 3: `scripts/catcher-hook.ts`**

```ts
// Stop hook. Does nothing unless this session is a visible helper (VA_HELPER_ID set).
import { existsSync } from 'node:fs';
import { text } from 'node:stream/consumers';
import { runCatcher, type StopInput } from '../src/catcher.ts';
import { readOrNull, startIdleWatcher, writeAtomic } from '../src/real-deps.ts';
import { lastAssistantTextFrom } from '../src/transcript.ts';

if (process.env.VA_HELPER_ID) {
  const input = JSON.parse(await text(process.stdin)) as StopInput;
  const output = runCatcher(input, process.env, {
    exists: existsSync,
    writeAtomic,
    lastAssistantText: (path) => {
      const jsonl = readOrNull(path);
      return jsonl === null ? null : lastAssistantTextFrom(jsonl);
    },
    startIdleWatcher,
    now: Date.now,
  });
  if (output !== null) process.stdout.write(JSON.stringify(output));
}
```

**Step 4: `scripts/activity-hook.ts`**

```ts
// UserPromptSubmit hook. Does nothing unless this session is a visible helper.
import { recordActivity } from '../src/catcher.ts';
import { writeAtomic } from '../src/real-deps.ts';

if (process.env.VA_HELPER_ID) recordActivity(process.env, { writeAtomic, now: Date.now });
```

**Step 5: `scripts/idle-watcher.ts`** (detached; one per helper, started by the catcher after the first answer)

```ts
// Closes a helper's tab after 10 minutes with no new prompt. Exits when the tab is gone.
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { parseActivity, shouldClose } from '../src/idle.ts';
import { helperFiles } from '../src/paths.ts';
import { isAlive, readOrNull, readPid } from '../src/real-deps.ts';

const id = process.argv[2];
if (id !== undefined && id !== '') {
  const files = helperFiles(process.env, id);
  for (;;) {
    await delay(30_000);
    const pid = readPid(files.wrapperPid);
    if (pid === null || !isAlive(pid)) break;
    if (shouldClose(parseActivity(readOrNull(files.activity)), Date.now())) {
      // Ending the tab's PowerShell ends claude with it; the profile closes the tab on exit.
      try {
        execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } catch {
        // already gone
      }
      break;
    }
  }
}
```

If T1.9 failed, replace Step 5 with a `Start-Job` loop inside `wrapperScript` (same rule, same files) and drop
`startIdleWatcher`.

**Step 6:** `npm run check`. Expected: PASS.

**Step 7: Manual check** (with `--plugin-dir` as in T3.3): ask for a waiting helper; expected: the starting
session prints the helper's answer as the helper's result and does not retry. Ask for a background helper;
expected: the answer arrives as a message. Leave one finished tab alone 10 minutes: it closes. Type into
another after it answers, then leave it: it closes 10 minutes after that reply. Close a tab mid-task: the
starting session reports "closed before giving an answer".

Commit: `feat: catch helper answers and close idle tabs`

---

## Phase 5: "NEEDS YOU" marker (only if T1.7 found a way)

### Task T5.1: Notification hook that retitles the tab

**Files:** Create `src/needs-you.ts`, `scripts/needs-you-hook.ts`, `test/needs-you.test.ts`. Modify
`hooks/hooks.json` (`Notification`, matcher `permission_prompt`), `test/hooks-config.test.ts`.

Build exactly the method T1.7 proved: a pure function `titleSequence(id: string, waiting: boolean): string`
returning `\x1b]0;NEEDS YOU - ${id}\x07` or `\x1b]0;${id}\x07` (tested), a hook script that writes it to
`\\.\CONOUT$` only when `VA_HELPER_ID` is set and the entry point is `cli`, and a reset to the plain title from
`scripts/activity-hook.ts` and `scripts/catcher-hook.ts`. If T1.7 needed `suppressApplicationTitle: false`,
change `FRAGMENT` and its test. If T1.7 found no way, skip this phase and keep the bell setting.

Commit: `feat: mark helper tabs waiting for a permission answer`

---

## Phase 6: Backup replacement tool (only if T1.2 showed gatekeepers run one after another)

### Task T6.1: "Start visible helpers" tool for bursts

Only build if T1.2 failed. Add an MCP server `src/server.ts` (dependency `@modelcontextprotocol/sdk`, as in
multi-manager) with one tool `start_visible_helpers({ helpers: [{ description, prompt, subagent_type?, model? }] })`
that runs `launch()` for each (export it from `src/gatekeeper.ts`), waits for all answers side by side with
`Promise.all(waitForFiles(...))`, and returns them in order using `answerReason` text per helper. Register it in
`plugin.json` `mcpServers`. In the gatekeeper, when a second `PreToolUse` arrives while one is already waiting
in the same session (track with a lock file `helpers/<session>.waiting`), deny with: "Several helpers at once:
use the start_visible_helpers tool with all of them in one call." Test the lock and the tool logic with fakes,
then by hand with the T1.2 prompt.

Commit: `feat: add backup tool for starting several visible helpers at once`

---

## Phase 7: Install and docs

### Task T7.1: README

**Files:** Create `README.md` with: what it does (one paragraph, plain words); install (below); how to switch
it off (`VISIBLE_AGENTS=off` in settings `env`); where the log is; known limits (from `spike/results.md`, the
deliver-window race in T4.1, teammates left alone, Windows Terminal only, permission mode copied from the
starting session and what T1.6 found about message approval).

Install section:

```
claude plugin marketplace add zakhodgsonamauk/visible-agents
claude plugin install visible-agents@visible-agents
```

Requires Node 25+ on PATH, Windows Terminal, and PowerShell 7 (`pwsh`). The Terminal profile installs itself the
first time a helper opens.

Commit: `docs: add README`

### Task T7.2: GitHub repo (needs the user's go)

Ask the user: public or private? Then `gh repo create zakhodgsonamauk/visible-agents --<visibility> --source . --push`.
Open a PR from `feat/visible-agents` to `main`. Do not merge.

### Task T7.3: List in the user's marketplace (needs the user's go)

Ask the user whether to also list it in `zakhodgson-plugins` (repo `zakhodgsonamauk/orchestrator-supaconductor`,
file `.claude-plugin/marketplace.json`). If yes, add an entry with `"source": { "source": "github", "repo":
"zakhodgsonamauk/visible-agents" }` on a branch there and open a PR. Then the install is one line:
`claude plugin install visible-agents@zakhodgson-plugins`.

---

## Phase 8: Hand click-through test

### Task T8.1: Real workflow run

Install the plugin from the local folder (`claude plugin marketplace add C:\dev\visible-agents`, then install),
open a fresh session in a small scratch project, and run `/orchestrator-supaconductor:go` on a small task
(e.g. "add a function that adds two numbers, with a test"). Check every acceptance criterion in `spec.md`,
including a `claude -p` run and a second-opinion deep job leaving helpers hidden (log shows `step-aside`).
Record results in `conductor/tracks/visible-agents_20261128/verification.md` with log excerpts. Report
anything that failed plainly.

---

## Plan Evaluation Report

**Track**: visible-agents_20261128
**Evaluator**: loop-plan-evaluator (Step 2), with CTO-style technical review
**Date**: 2026-11-28
**Board Review**: not run (the user asked for no Board of Directors)

| Check | Status |
|-------|--------|
| Scope Alignment | PASS (all 10 spec requirements covered; one small extra, non-blocking N12) |
| Overlap Detection | PASS (no other tracks, no existing code) |
| Dependencies | PASS (user-approval steps called out; see N13) |
| Task Quality | FAIL (fix 1: a manual check cannot pass as written) |
| Proving-test coverage | FAIL (fixes 2-4: a false PASS is possible, and two risky assumptions are untested) |
| DAG Valid | FAIL (fix 5: parallel tasks edit the same files; dependencies missing) |
| Code correctness (hand-traced) | PASS. Traced by hand: naming slug (all 4 tests), wait loop (all 6), gatekeeper with fake deps (all 9), catcher (all 6), tab/wrapper regexes, reasons, idle, transcript, real-deps, terminal-profile, hooks-config. All would pass. No enums, parameter properties or namespaces; inline `type` imports are fine for Node 25 type stripping. |

### Verdict: FAIL

The code is sound. Five small plan edits are needed before execution. None of them is a redesign.

### Blocking fixes

1. **T4.2 Step 7 (and T3.3): manual check hangs for 60 minutes.** The catcher (`Stop`) and activity
   (`UserPromptSubmit`) hooks are registered in the plugin's `hooks/hooks.json`. But the manual checks load the
   plugin only in the starting session (`claude --plugin-dir ...`). The helper tab runs plain `claude`, so it
   has no catcher, `answer.md` is never written, and the gatekeeper waits the full 60 minutes. Nested helpers
   cannot be tested in dev for the same reason. This also departs from the design ("extra settings passed to
   each helper session add an end-of-turn (Stop) hook"), and it makes every session the user opens start Node
   on every turn and every prompt.
   **Correction:**
   - Give `helperSettings(who)` a `pluginRoot` argument and have it emit
     `hooks: { Stop: [{hooks:[{type:'command',command:'node',args:[join(pluginRoot,'scripts','catcher-hook.ts')],timeout:15}]}], UserPromptSubmit: [{hooks:[{type:'command',command:'node',args:[join(pluginRoot,'scripts','activity-hook.ts')],timeout:5}]}] }`.
     The gatekeeper passes `pluginRoot = deps.env.CLAUDE_PLUGIN_ROOT ?? join(import.meta.dirname, '..')`
     (add `pluginRoot` to `GatekeeperDeps`).
   - Remove `Stop` and `UserPromptSubmit` from `hooks/hooks.json`. Change the T4.2 hooks-config test to assert
     that `hooks.json` has only `PreToolUse`, and extend `test/setup.test.ts` to assert the two hook script paths.
   - In `claudeArgs`, add `'--plugin-dir', pluginRoot` when `pluginRoot` is not under
     `~/.claude/plugins` (the plugin was loaded with `--plugin-dir`), so nested helpers work in dev. Test it.
   - Add a step to T1.8: confirm that a Stop hook given in a `--settings` file runs in the tab.

2. **T1.2: a false PASS is possible, and it decides the architecture (A, or backup B).** `started` is logged
   before the sleep. If `SPIKE_SLEEP_MS` from the `--settings` `env` block never reaches the hook process,
   five hooks running one after another would all finish at once, start within 2 s of each other, and look
   side by side.
   **Correction:** in T1.2, a PASS also requires each of the 5 lines to show `ended - started >= 19 s` and
   `env.SPIKE_SLEEP_MS = "20000"`. Record that `--settings` `env` reaches hook processes. Fix 1 relies on that
   too (`VA_HELPER_ID`, `VA_ROOT` and `VA_PARENT_SESSION` reach the catcher and the nested gatekeeper only
   that way).

3. **T1.5: the real hook time limit (3700 s) is never proven.** The design says "confirm the 60-minute hook
   time limit is allowed". T1.5 tests `timeout: 700` with a 650 s sleep. If Claude Code caps hook timeouts
   (for example at 10 or 30 minutes), the gatekeeper is killed. A timed-out hook does not block, so the hidden
   helper then runs as well as the visible one: duplicate work.
   **Correction:** `settings-s5.json` uses `"timeout": 3700` (the value in `hooks/hooks.json`) with
   `SPIKE_SLEEP_MS=650000`, and a second background run uses `SPIKE_SLEEP_MS=1900000` (31 min) to detect a
   30-minute cap. Record both. If the time limit is capped, set `DEFAULT_LIMITS.limitMs` to the cap minus
   2 minutes, and set the `reasons`/`timeoutReason` minutes from it.

4. **T1.3: answer length is never tested.** Answers from supaconductor evaluators and executors are often
   10-30k characters. Whether Claude Code cuts a long `permissionDecisionReason` short is unknown. If it does,
   answers are lost without any error.
   **Correction:** add a T1.3 variant whose deny reason carries a 30,000-character answer with a unique marker
   at the end. Ask Claude to quote the marker. If it is cut short, change `answerReason` to include the first
   ~8,000 characters plus "The full answer is in <answer.md path>; Read it before continuing". Pass the path
   in from the gatekeeper and test it.

5. **DAG: parallel tasks edit the same files, and dependencies are missing.** T4.1-T4.2 run side by side with
   T3.1-T3.3. But T4.2 edits `hooks/hooks.json` and `test/hooks-config.test.ts`, both created by T3.3, and
   `scripts/catcher-hook.ts` imports `startIdleWatcher`/`writeAtomic` from T3.2's `src/real-deps.ts`.
   **Correction:** in the DAG block, make T4.2 depend on T3.3. Also add the missing edges:
   - T2.5 depends on T2.4 (imports `AgentCall`; tsc fails otherwise);
   - T1.3 depends on T2.6 (needs `answerReason` text);
   - T1.8 depends on T2.5 (already said in the prose; put it in the DAG).

### Non-blocking fixes

- **N1. Idle closer can kill a working helper (T4.2 / `src/idle.ts`).** A follow-up arriving as a
  cross-session message may not fire `UserPromptSubmit`. Activity then stays `busy:false` with the old time,
  and the tab is killed mid-reply 10 minutes after the first answer. Correction: have the catcher store
  `transcript_path` in `activity.json`. `idle-watcher.ts` then treats the transcript file's modified time as
  activity too (`shouldClose` uses `max(at, mtime)`). In T1.6, record whether an incoming message fires
  `UserPromptSubmit`.
- **N2. Duplicate helper after `never-started` (T3.1).** A tab that starts after the 30-second grace still
  runs alongside the hidden fallback. Correction: before returning the fallback, the gatekeeper writes a
  `cancelled` file (add it to `HelperFiles`). `wrapperScript` adds `if (Test-Path -LiteralPath <cancelled>) { exit 0 }`
  before `& claude`.
- **N3. An error after the tab opens lets the hidden helper run too (T3.1).** `deps.log` and `waitFor` can
  throw after `launch` succeeds, and the hook script's catch then outputs nothing. Correction: wrap `deps.log`
  in try/catch inside `runGatekeeper`. After a successful launch, any exception writes `files.deliver` and
  returns `deny(startedReason(id))`.
- **N4. Spec requirement 7 ("gatekeeper fails → one-line warning") is not met.** `scripts/gatekeeper-hook.ts`
  only logs. Correction: in its catch, write `{ systemMessage: fallbackWarning('internal error, see the log') }`
  to stdout.
- **N5. An empty `last_assistant_message: ""` saves an empty answer (`src/catcher.ts`).** Correction: use
  `str(input.last_assistant_message) ?? fromTranscript() ?? '(the helper finished without a text reply)'`.
- **N6. Prompt passed on the command line (T2.5 / T1.8).** Windows caps a command line at 32,767 characters.
  Correction: whatever T1.8 finds, prompts over ~24,000 characters always use the "Read your task from
  <prompt file>" fallback. A prompt starting with `-` would be read as an option: put `'--'` before `$vaPrompt`
  if T1.8 shows `claude` accepts it.
- **N7. The first window can split.** Five simultaneous `wt -w va-x new-tab` calls with no existing window
  may open more than one window. Correction: add a burst test to T1.8. If the window splits, the gatekeeper
  holds a short lock file (`helpers/<window>.lock`) while it opens the first tab.
- **N8. Terminal profile on first use (T3.2).** Windows Terminal reads fragments when it starts. In an
  already-running Terminal the first tabs fall back to the default profile: the title gets overwritten and
  the tab does not close on exit. Correction: also call `ensureTerminalProfile` from a `SessionStart` hook, or
  from the install step, and say in the README "restart Windows Terminal once after install".
- **N9. T1.4: the teammate field is assumed, never seen.** Agent teams are on in the user's settings, so
  actually spawn one teammate in T1.4 to confirm `tool_input.team_name`. Otherwise teammate spawns could be
  turned into tabs.
- **N10. T1.5: no fallback screen signal.** Name fallback signals to record in case second-opinion's Agent SDK
  children inherit `CLAUDE_CODE_ENTRYPOINT=cli` from the interactive session that started the MCP server:
  for example `CLAUDE_AGENT_SDK_VERSION`, any hook-input difference, or the parent `claude` process using
  `--output-format stream-json`. Log all environment keys for that run, not just `CLAUDE*`.
- **N11. T1.3: no burst test in auto mode.** Add a burst of 5 denied helpers in `auto` mode and confirm that
  repeated denials do not pause the session or prompt the user.
- **N12. Scope extra and churn (T0.1 Step 6).** The project `.claude/settings.json` Stop hook runs the full
  `npm run check` (up to 300 s) at every turn end. It is not in the spec, and it fails every turn until
  `npm install` is approved. Drop it, or add it only after T0.1 Step 7 succeeds.
- **N13. User is away: say what can go ahead meanwhile.** These steps need the user: T0.1 Step 1
  (`npm install`), T1.5 (`~/.claude/settings.json`), T1.10 Step 3, T6.1 (adds runtime dependency
  `@modelcontextprotocol/sdk`, which contradicts the spec's "no runtime npm dependencies"; needs the user's
  OK), and T7.2/T7.3 (GitHub). Note that T1.1-T1.4, T1.6-T1.9 and Phase 2's `node --test` need no npm
  packages and can go ahead; typecheck and lint wait for approval.
- **N14. Windows hygiene (T3.2 / T2.5).**
  - `launchEnv` and `STRIP_ENV` should also drop `VA_*`; the helper settings set them again.
  - Restore multi-manager's kill-on-close Job (`jobSnippet` in `wrapper.ts`) in `wrapperScript`, so anything a
    helper starts dies when the user closes its tab. The idle closer's `taskkill /T` only covers its own close.
- **N15. Helper folders are never cleaned up.** Correction: the gatekeeper prunes `helpers/*` folders older
  than 7 days (best effort, errors ignored).
- **N16. Transcript fallback returns only part of a reply (T2.8).** Claude Code writes one JSONL line per
  content block, so the fallback returns only the last text block. Correction: join consecutive trailing
  assistant lines that share `message.id`.
- **N17. Test numbering differs between spec and plan.** The spec says "proving tests 1-8" and "proving test 6"
  for NEEDS YOU; the plan uses T1.2-T1.9 (NEEDS YOU = T1.7). Add the mapping at the top of
  `spike/results.md`.
- **N18. Spec asks for a one-line install (T7.1).** Chain the README install with `&&` into one line.
- **N19. Hardcoded grace period (T3.1).** The `never-started` message hardcodes "30 seconds". Use
  `limits.startGraceMs`.
- **N20. Model when none is given.** With no `model` in the call, a hidden helper inherits the parent's model,
  but the tab uses the user's default model. Note it in the README's known limits, unless T1.4 shows a model
  field in the hook input.
- **N21. The DAG is ASCII only.** Optional: add a machine-readable `dag:` block for the parallel dispatcher.

### CTO review summary

- **Architecture.** Sound and testable. Every outside action is passed in as a dependency, the files on disk
  form a simple contract, and there is no shared database. The deny-with-answer approach depends on how
  Claude Code treats denials. Fixes 2-4 and N11 make sure the proving tests check exactly those points.
- **Failure handling.** The rule "never leave the starting session stuck" is mostly met. The remaining gaps
  are duplicate-helper paths (N2, N3, fix 3) and one false "idle" (N1).
- **Windows specifics.** Quoting matches multi-manager: `psQuote` with curly quotes, `;` escaped for `wt`,
  `-EncodedCommand`, no `windowsHide` on `wt.exe`, `CLAUDE_*` variables stripped. The new risks are the
  command-line length (N6), creating the first window in a burst (N7) and when fragments load (N8).

## Plan Re-evaluation (Revision 2)

**Evaluator**: loop-plan-evaluator, round 2. **Date**: 2026-11-28. Board not run (the user asked for none).
Scope: round-1 blocking fixes, the Revision 2 snippets, and any new blocking problem. Plan text only.

### Verdict: PASS (one condition carried forward)

**Round-1 blocking fixes**
1. Helper hooks: resolved. `helperSettings` emits Stop and UserPromptSubmit with absolute `scriptsDir` paths,
   `hooks.json` holds only PreToolUse, and `--plugin-dir` is passed when the plugin is not under `<claudeDir>/plugins`.
   T1.8 data: Stop hooks from a `--settings` file fired in tabs (log-s6*, log-s8*).
2. Resolved by T1.2 (5 x 20.0 s, started within 1.7 s; the settings `env` reached the hooks).
3. **Not settled yet; the plan's rule is accepted as a condition.** The t650/t1900 runs are still going
   (`out-t*.txt` empty, no `log-t*.jsonl`). Condition: record the result in `spike/results.md` before T3.1 is closed.
   If capped, change `DEFAULT_LIMITS.limitMs` in `src/wait.ts` (T2.7) to the cap minus 2 minutes, and adjust the
   `60 minutes` test in the gatekeeper test.
4. Resolved by T1.3 (30 378-character reason arrived intact).
5. Resolved. The DAG is now serial from T3.1 to T4.2, and the T1.x edges no longer matter.

**Snippet consistency (traced):** gatekeeper deps match `real-deps` exports and `gatekeeper-hook.ts`; catcher
matches catcher-hook; idle matches idle-watcher (`lastWriteMs(activity?.transcript)`); setup matches the
hooks-config test; tab, wrapper and transcript are correct (the new loop passes both the old and the new
fixture). Everything erases cleanly under Node 25 type stripping: no enums, namespaces or parameter properties.

### Non-blocking notes (fix while building)
- N1. `test/gatekeeper.test.ts` `fakeDeps` must default `sessionName: () => 'parent-name'`. Otherwise the
  existing background test becomes a waiting call and fails. Also add `fileExists: () => true`, `scriptsDir`,
  `profileReady: () => true` and `prune: () => {}`.
- N2. In `runGatekeeper`, change `const call` to `let call` (step 2 reassigns it). Write `let outcome: WaitOutcome;` rather than a bare `let outcome;`.
- N3. `parseActivity` must add `transcript` only when it is a string, using a spread. A `transcript: undefined` key fails the strict `deepEqual` tests.
- N4. `src/real-deps.ts` needs new imports: `readdirSync`, `statSync`, `rmSync`, `dataDir`, and
  `findSessionName`/`readSessionFiles`/`sessionsDir` from `./sessions.ts`. Merge the second `node:path` import
  in `paths.ts` into the first.
- N5. `profileReady` should catch errors and return false. As written, a failed fragment write throws inside `launch()`, so the helper runs hidden instead.
- N6. Give `timeoutReason` the default `messageable = true`, or update the 2-argument calls in `test/reasons.test.ts`.
- N7. Job snippet: rename `MmKillOnCloseJob` in all three places (`-as [type]`, `::Enable`, and the class), and `$mmWhy` to `$vaWhy`.
- N8. Terminal profile: `suppressApplicationTitle: true` hides the status symbol that Revision 2 relies on (T1.7).
  Set it to `false`. The title stays `<symbol> <helper id>`, because `-n id` sets the session name, so spec item 3 still holds.
- N9. Pointer prompt (over 25 000 chars): `task.md` sits outside the helper's working folder, so Read may ask for approval.
  Add `permissions.additionalDirectories: [files.dir]` to the helper settings.
- N10. DAG wording: T2.4 also depends on T2.1 (it imports `util.ts`), and T3.3 depends on T0.2 (`hooks/hooks.json`).
  The `paths.ts` additions (`claudeDir`, `isInsideFolder`, `task`, `cancelled`) belong to T2.1, because T2.10 imports them.
- N11. `findSessionName` returns the first match. A stale `<pid>.json` with the same `sessionId` (after a crash or
  resume) could give an old name. Prefer the file whose `pid` is alive, or the newest by modified time.
- N12. Per the caller's rules, `metadata.json` and the message bus were not updated. The orchestrator should advance them.
