import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureTerminalProfile, FRAGMENT, fragmentPath } from '../src/terminal-profile.ts';
import { WT_PROFILE } from '../src/tab.ts';

test('writes the profile once, then leaves it alone', () => {
  const env = { LOCALAPPDATA: mkdtempSync(join(tmpdir(), 'va-')) };
  const first = ensureTerminalProfile(env);
  assert.equal(first.written, true);
  assert.equal(first.path, fragmentPath(env));
  assert.deepEqual(JSON.parse(readFileSync(first.path, 'utf8')), FRAGMENT);
  assert.equal(ensureTerminalProfile(env).written, false);
});

test('fragment sits in Windows Terminal\'s per-user fragments folder', () => {
  assert.equal(
    fragmentPath({ LOCALAPPDATA: 'C:\\L' }),
    join('C:\\L', 'Microsoft', 'Windows Terminal', 'Fragments', 'visible-agents', 'visible-agents.json'),
  );
});

test('profile closes the tab on exit, rings the bell, and lets Claude Code set the title', () => {
  const profile = FRAGMENT.profiles[0];
  assert.equal(profile.name, WT_PROFILE);
  assert.equal(profile.closeOnExit, 'always');
  // Claude Code's status symbol lives in the title (proving test T1.7, plan review N8).
  assert.equal(profile.suppressApplicationTitle, false);
  assert.deepEqual(profile.bellStyle, ['window', 'taskbar']);
});
