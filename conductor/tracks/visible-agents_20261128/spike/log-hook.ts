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
