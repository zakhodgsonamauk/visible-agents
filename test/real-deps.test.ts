import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  appendLog, isSameProcess, lastWriteMs, launchEnv, parsePidRecord, processStartTime, profileReady, pruneHelpers, readOrNull, readPid,
  readPidRecord, sessionNameOf, waitingOnHelpers, writeAtomic, writeFileMkdir,
} from '../src/real-deps.ts';
import { dataDir, helperFiles, logPath } from '../src/paths.ts';

const tempDir = () => mkdtempSync(join(tmpdir(), 'va-'));

test('launch environment drops the caller\'s Claude Code variables but keeps agent teams', () => {
  const env = launchEnv({ PATH: 'p', CLAUDECODE: '1', CLAUDE_PID: '9', CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1' });
  assert.deepEqual(env, { PATH: 'p', CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1' });
});

test('atomic write creates folders and the file', () => {
  const path = join(tempDir(), 'a', 'b.txt');
  writeAtomic(path, 'hi');
  assert.equal(readFileSync(path, 'utf8'), 'hi');
  writeAtomic(path, 'again');
  assert.equal(readFileSync(path, 'utf8'), 'again');
});

test('plain write creates folders too', () => {
  const path = join(tempDir(), 'x', 'y.txt');
  writeFileMkdir(path, 'ok');
  assert.equal(readOrNull(path), 'ok');
  assert.equal(readOrNull(join(tempDir(), 'missing')), null);
});

test('pid file reading rejects junk', () => {
  const dir = tempDir();
  writeAtomic(join(dir, 'good'), '1234\r\n');
  writeAtomic(join(dir, 'bad'), 'x');
  assert.equal(readPid(join(dir, 'good')), 1234);
  assert.equal(readPid(join(dir, 'bad')), null);
  assert.equal(readPid(join(dir, 'missing')), null);
});

test('pid file with a start time: the pid still reads, and the start time is kept as text', () => {
  const dir = tempDir();
  writeAtomic(join(dir, 'pid'), '51216 134403822711705305');
  assert.equal(readPid(join(dir, 'pid')), 51216);
  assert.deepEqual(readPidRecord(join(dir, 'pid')), { pid: 51216, startTime: '134403822711705305' });
  writeAtomic(join(dir, 'old'), '1234\r\n');
  assert.deepEqual(readPidRecord(join(dir, 'old')), { pid: 1234, startTime: null });
  assert.equal(readPidRecord(join(dir, 'missing')), null);
  assert.equal(parsePidRecord('x 5'), null);
});

test('same process: alive with the recorded start time; a recycled pid has another start time', () => {
  const check = (alive: boolean, start: string | null) => {
    const asked: number[] = [];
    return { asked, check: { alive: () => alive, startTimeOf: (pid: number) => { asked.push(pid); return start; } } };
  };
  const dead = check(false, '1');
  assert.equal(isSameProcess({ pid: 7, startTime: '1' }, dead.check), false);
  assert.deepEqual(dead.asked, [], 'a dead pid needs no PowerShell run');
  assert.equal(isSameProcess({ pid: 7, startTime: '1' }, check(true, '1').check), true);
  assert.equal(isSameProcess({ pid: 7, startTime: '1' }, check(true, '2').check), false, 'recycled pid');
  assert.equal(isSameProcess({ pid: 7, startTime: '1' }, check(true, null).check), false, 'gone between the two checks');
  assert.equal(isSameProcess({ pid: 7, startTime: null }, check(true, '2').check), true, 'old pid file without a start time');
});

test('process start time of this process matches what PowerShell reports for it twice, and a missing pid has none', { skip: process.platform !== 'win32' }, () => {
  const mine = processStartTime(process.pid);
  assert.match(mine ?? '', /^\d+$/);
  assert.equal(processStartTime(process.pid), mine);
  assert.equal(processStartTime(999_999_999), null);
});

test('log lines are appended as JSON with a time', () => {
  const env = { LOCALAPPDATA: tempDir() };
  appendLog(env, { decision: 'a', why: 'b' });
  appendLog(env, { decision: 'c', why: 'd' });
  const lines = readFileSync(logPath(env), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(lines.map((line) => line.decision), ['a', 'c']);
  assert.equal(typeof lines[0].at, 'string');
});

test('prunes helper folders older than 7 days and keeps fresh ones', () => {
  const env = { LOCALAPPDATA: tempDir() };
  const helpers = join(dataDir(env), 'helpers');
  const old = join(helpers, 'old-1');
  const fresh = join(helpers, 'fresh-1');
  mkdirSync(old, { recursive: true });
  mkdirSync(fresh, { recursive: true });
  writeFileSync(join(old, 'answer.md'), 'x');
  const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60_000);
  utimesSync(old, eightDaysAgo, eightDaysAgo);
  pruneHelpers(env);
  assert.equal(existsSync(old), false);
  assert.equal(existsSync(fresh), true);
});

test('pruning with no helpers folder does nothing', () => {
  assert.doesNotThrow(() => pruneHelpers({ LOCALAPPDATA: tempDir() }));
});

test('Terminal profile: not ready when just installed, ready after that, not ready when it cannot be written', () => {
  const env = { LOCALAPPDATA: tempDir() };
  assert.equal(profileReady(env), false);
  assert.equal(profileReady(env), true);
  // A file where the folder should be: the write fails, and that must not throw (plan review N5).
  const blocked = tempDir();
  writeFileSync(join(blocked, 'Microsoft'), 'not a folder');
  assert.equal(profileReady({ LOCALAPPDATA: blocked }), false);
});

test('session name is looked up in Claude Code\'s session files', () => {
  const config = tempDir();
  mkdirSync(join(config, 'sessions'));
  writeFileSync(join(config, 'sessions', '111.json'), JSON.stringify({ sessionId: 's-1', name: 'va-scratch-10' }));
  const nameOf = sessionNameOf({ CLAUDE_CONFIG_DIR: config });
  assert.equal(nameOf('s-1'), 'va-scratch-10');
  assert.equal(nameOf('s-2'), null);
});

test('last write time of a file, or null', () => {
  const path = join(tempDir(), 'f.jsonl');
  writeFileSync(path, '{}');
  assert.equal(typeof lastWriteMs(path), 'number');
  assert.equal(lastWriteMs(undefined), null);
  assert.equal(lastWriteMs(join(tempDir(), 'missing')), null);
});

test('a helper is waiting on its own helpers only while one is alive and has not answered', () => {
  const env = { LOCALAPPDATA: tempDir() };
  const outer = helperFiles(env, 'outer');
  const child = (id: string, files: Record<string, string>) => {
    writeFileMkdir(join(outer.children, id), '');
    const c = helperFiles(env, id);
    for (const [key, content] of Object.entries(files)) writeFileMkdir((c as unknown as Record<string, string>)[key], content);
  };
  const waiting = waitingOnHelpers(env);
  assert.equal(waiting('outer'), false, 'no children folder');
  child('answered', { answer: 'done', wrapperPid: String(process.pid) });
  child('dead', { wrapperPid: '999999' });
  assert.equal(waiting('outer'), false, 'answered and dead children do not count');
  child('alive', { wrapperPid: String(process.pid) });
  assert.equal(waiting('outer'), true, 'a live child without an answer counts');
});

test('a child whose tab has not recorded its pid counts only for its first minute', () => {
  const env = { LOCALAPPDATA: tempDir() };
  const outer = helperFiles(env, 'outer');
  writeFileMkdir(join(outer.children, 'starting'), '');
  writeFileMkdir(helperFiles(env, 'starting').settings, '{}');
  assert.equal(waitingOnHelpers(env)('outer'), true);
  const old = (Date.now() - 120_000) / 1000;
  utimesSync(helperFiles(env, 'starting').dir, old, old);
  assert.equal(waitingOnHelpers(env)('outer'), false);
});
