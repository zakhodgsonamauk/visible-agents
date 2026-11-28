import type { Env } from './paths.ts';

export interface ScreenCheck {
  screen: boolean;
  why: string;
}

/**
 * Is someone watching a terminal, so a helper can open as a visible tab? Interactive terminal sessions have
 * CLAUDE_CODE_ENTRYPOINT=cli and CLAUDE_CODE_SESSION_ATTENDED=1; -p runs have sdk-cli and 0, and Agent SDK runs
 * (second-opinion's deeper jobs) have another entry point (proving test T1.5). VA_HELPER_ID is deliberately not
 * used: SDK runs started inside a helper tab inherit it.
 */
export function checkScreen(env: Env, platform: string): ScreenCheck {
  if (env.VISIBLE_AGENTS === 'off') return { screen: false, why: 'switched off with VISIBLE_AGENTS=off' };
  if (platform !== 'win32') return { screen: false, why: `platform ${platform} is not Windows` };
  const entry = env.CLAUDE_CODE_ENTRYPOINT;
  if (entry !== 'cli') return { screen: false, why: `entry point is ${entry ?? 'unset'}, not an interactive terminal` };
  if (env.CLAUDE_CODE_SESSION_ATTENDED === '0') return { screen: false, why: 'session is not attended' };
  return { screen: true, why: 'interactive terminal session' };
}
