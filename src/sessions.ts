import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { claudeDir, type Env } from './paths.ts';
import { isRecord, str } from './util.ts';

/** Claude Code writes ~/.claude/sessions/<pid>.json for every running session (proving test T1.6). */
export function sessionsDir(env: Env): string {
  return join(claudeDir(env), 'sessions');
}

/**
 * Current messaging name of a running session, from Claude Code's own session files. A crash can leave an old
 * file with the same sessionId behind, so the one with the largest numeric `updatedAt` wins; without dates, the
 * first match.
 */
export function findSessionName(contents: string[], sessionId: string): string | null {
  let best: { name: string | null; updatedAt: number } | null = null;
  for (const content of contents) {
    let data: unknown;
    try {
      data = JSON.parse(content);
    } catch {
      continue; // a file caught mid-write; skip it
    }
    if (!isRecord(data) || data.sessionId !== sessionId) continue;
    const updatedAt = typeof data.updatedAt === 'number' && Number.isFinite(data.updatedAt) ? data.updatedAt : -Infinity;
    if (best === null || updatedAt > best.updatedAt) best = { name: str(data.name) ?? null, updatedAt };
  }
  return best?.name ?? null;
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
