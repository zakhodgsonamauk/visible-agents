import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Env } from './paths.ts';
import { WT_PROFILE } from './tab.ts';

/**
 * The Windows Terminal profile helper tabs open with. Claude Code sets the tab title to a status symbol plus the
 * session name, so the title is not suppressed (proving test T1.7, plan review N8); the bell marks a tab that
 * needs attention.
 */
export const FRAGMENT = {
  profiles: [{
    name: WT_PROFILE,
    commandline: 'cmd.exe',
    closeOnExit: 'always',
    suppressApplicationTitle: false,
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
