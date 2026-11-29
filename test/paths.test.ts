import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { claudeDir, dataDir, helperFiles, isInsideFolder, logPath } from '../src/paths.ts';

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
  assert.equal(files.task, join(files.dir, 'task.md'));
  assert.equal(files.cancelled, join(files.dir, 'cancelled'));
  assert.equal(files.delivered, join(files.dir, 'delivered'));
  assert.equal(files.closed, join(files.dir, 'closed'));
  assert.equal(files.answerPending, join(files.dir, 'answer-pending.md'));
});

test('a path is inside a folder only when it is the folder or below it', () => {
  assert.equal(isInsideFolder('C:\\a\\b', 'C:\\a'), true);
  assert.equal(isInsideFolder('C:\\a', 'C:\\a'), true);
  assert.equal(isInsideFolder('C:\\ab', 'C:\\a'), false);
  assert.equal(isInsideFolder('D:\\a', 'C:\\a'), false);
});

test('Claude folder honours CLAUDE_CONFIG_DIR, else ~/.claude', () => {
  assert.equal(claudeDir({ CLAUDE_CONFIG_DIR: 'C:\\cfg' }), 'C:\\cfg');
  assert.equal(claudeDir({}), join(homedir(), '.claude'));
});
