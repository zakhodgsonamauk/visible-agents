import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findSessionName, readSessionFiles, sessionsDir } from '../src/sessions.ts';

const file = (o: unknown) => JSON.stringify(o);

test('finds the name of the session with a matching id', () => {
  const contents = [file({ pid: 1, sessionId: 'other', name: 'nope' }), file({ pid: 2, sessionId: 'abc', name: 'parent-test' })];
  assert.equal(findSessionName(contents, 'abc'), 'parent-test');
});

test('no matching session gives null', () => {
  assert.equal(findSessionName([file({ sessionId: 'other', name: 'nope' })], 'abc'), null);
  assert.equal(findSessionName([], 'abc'), null);
});

test('junk files are skipped', () => {
  assert.equal(findSessionName(['{half', 'null', '[1]', file({ sessionId: 'abc', name: 'ok' })], 'abc'), 'ok');
});

test('a matching session without a name gives null', () => {
  assert.equal(findSessionName([file({ sessionId: 'abc' })], 'abc'), null);
  assert.equal(findSessionName([file({ sessionId: 'abc', name: '' })], 'abc'), null);
});

test('leftover files with the same id: the most recently updated one wins', () => {
  const contents = [
    file({ sessionId: 'abc', name: 'old', updatedAt: 100 }),
    file({ sessionId: 'abc', name: 'new', updatedAt: 300 }),
    file({ sessionId: 'abc', name: 'middle', updatedAt: 200 }),
  ];
  assert.equal(findSessionName(contents, 'abc'), 'new');
});

test('leftover files without updatedAt: the first match wins', () => {
  const contents = [file({ sessionId: 'abc', name: 'first' }), file({ sessionId: 'abc', name: 'second' })];
  assert.equal(findSessionName(contents, 'abc'), 'first');
});

test('a dated match beats an undated one', () => {
  const contents = [file({ sessionId: 'abc', name: 'undated' }), file({ sessionId: 'abc', name: 'dated', updatedAt: 1 })];
  assert.equal(findSessionName(contents, 'abc'), 'dated');
});

test('session files live in the Claude folder', () => {
  assert.equal(sessionsDir({ CLAUDE_CONFIG_DIR: 'C:\\cfg' }), join('C:\\cfg', 'sessions'));
});

test('reads only the .json files of a folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'va-sessions-'));
  try {
    writeFileSync(join(dir, '1.json'), file({ sessionId: 'a' }));
    writeFileSync(join(dir, '2.json'), file({ sessionId: 'b' }));
    writeFileSync(join(dir, '3.key'), 'secret');
    assert.deepEqual(readSessionFiles(dir).sort(), [file({ sessionId: 'a' }), file({ sessionId: 'b' })]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a missing folder gives no files', () => {
  assert.deepEqual(readSessionFiles(join(tmpdir(), 'va-no-such-folder-9f3e')), []);
});
