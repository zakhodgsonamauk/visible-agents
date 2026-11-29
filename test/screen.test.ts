import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkScreen } from '../src/screen.ts';

test('interactive terminal session has a screen', () => {
  assert.equal(checkScreen({ CLAUDE_CODE_ENTRYPOINT: 'cli' }, 'win32').screen, true);
  assert.equal(checkScreen({ CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_SESSION_ATTENDED: '1' }, 'win32').screen, true);
});

test('Agent SDK run has no screen', () => {
  const result = checkScreen({ CLAUDE_CODE_ENTRYPOINT: 'sdk-ts' }, 'win32');
  assert.equal(result.screen, false);
  assert.match(result.why, /sdk-ts/);
});

test('-p run has no screen', () => {
  assert.equal(checkScreen({ CLAUDE_CODE_ENTRYPOINT: 'sdk-cli', CLAUDE_CODE_SESSION_ATTENDED: '0' }, 'win32').screen, false);
});

test('unattended session has no screen even with the cli entry point', () => {
  const result = checkScreen({ CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_SESSION_ATTENDED: '0' }, 'win32');
  assert.equal(result.screen, false);
  assert.match(result.why, /not attended/);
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
