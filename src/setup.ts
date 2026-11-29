import { join } from 'node:path';

export const HELPER_RULE = [
  'You are a visible helper: another Claude Code session started you in this Windows Terminal tab instead of a hidden subagent.',
  'The person can watch this tab and may type into it.',
  "Your first finished reply is handed back to the session that started you as your result, exactly like a subagent's final report.",
  'If you start helpers of your own, your result is the reply you give after their answers have arrived.',
  'Make that reply complete and self-contained. Do not end it with a question unless you cannot continue without an answer.',
  'Stop background shells and monitors you started before your final reply, unless the task is to leave them running.',
  '',
].join('\n');

export interface HelperSetup {
  id: string;
  /** Session id of the top-level session; picks the Terminal window for nested helpers. */
  root: string;
  /** Session id of the session that started this helper; where a message answer goes. */
  parentSessionId: string;
  /** Absolute folder of this plugin's scripts. */
  scriptsDir: string;
  /** This helper's own folder (HelperFiles.dir), which holds task.md. */
  helperDir: string;
}

export function helperSettings(s: HelperSetup): string {
  const hook = (script: string, timeout: number) => [
    { hooks: [{ type: 'command', command: 'node', args: [join(s.scriptsDir, script)], timeout }] },
  ];
  const settings = {
    env: { VA_HELPER_ID: s.id, VA_ROOT: s.root, VA_PARENT_SESSION: s.parentSessionId },
    permissions: {
      // Lets a helper deliver a message answer without stopping to ask (proving test T1.6).
      allow: ['SendMessage', 'ListAgents'],
      // Lets a helper read a long task from task.md without stopping to ask.
      additionalDirectories: [s.helperDir],
    },
    // Only helpers run these, so they live here and not in hooks/hooks.json (plan review fix 1).
    hooks: {
      Stop: hook('catcher-hook.ts', 15),
      UserPromptSubmit: hook('activity-hook.ts', 5),
      PostToolUse: [{ matcher: 'SendMessage', hooks: hook('delivered-hook.ts', 5)[0].hooks }],
    },
  };
  return `${JSON.stringify(settings, null, 2)}\n`;
}

/** Windows caps a command line at 32 767 characters, so very long tasks are passed as a pointer to task.md. */
export const PROMPT_POINTER_LIMIT = 25_000;

/** Length on the command line: quotes and backslashes may be escaped, so they count twice (evaluation N6). */
function escapedLength(task: string): number {
  return task.length + (task.match(/["\\]/g)?.length ?? 0);
}

export function promptText(task: string, taskFile: string): string {
  if (escapedLength(task) <= PROMPT_POINTER_LIMIT) return task;
  return `Your task is long, so it is in a file. Read ${taskFile} in full first, then do exactly what it says.`;
}
