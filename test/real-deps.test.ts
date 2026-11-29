import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  appendLog, helperQuiet, isSameProcess, lastWriteMs, launchEnv, notifierEnv, parseChildProcesses, parsePidRecord, processStartTime, profileReady, pruneHelpers, readOrNull,
  readPid, readPidRecord, sessionNameOf, waitingOnHelpers, wrapperGoneCheck, writeAtomic, writeFileMkdir,
} from '../src/real-deps.ts';
import { dataDir, helperFiles, logPath } from '../src/paths.ts';
import { guardClosedMessage } from '../src/reasons.ts';

const tempDir = () => mkdtempSync(join(tmpdir(), 'va-'));

test('launch environment drops the caller\'s Claude Code variables but keeps agent teams', () => {
  const env = launchEnv({ PATH: 'p', CLAUDECODE: '1', CLAUDE_PID: '9', CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1' });
  assert.deepEqual(env, { PATH: 'p', CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1' });
  const hookVars = launchEnv({ PATH: 'p', CLAUDE_PLUGIN_ROOT: 'r', CLAUDE_PLUGIN_DATA: 'd', CLAUDE_PROJECT_DIR: 'c', CLAUDE_ENV_FILE: 'e', CLAUDE_CONFIG_DIR: 'k' });
  assert.deepEqual(hookVars, { PATH: 'p', CLAUDE_CONFIG_DIR: 'k' }, 'hook variables go too; the config folder stays');
});

test('the log is rotated once it passes 1 MB', () => {
  const env = { LOCALAPPDATA: tempDir() };
  writeFileMkdir(logPath(env), 'x'.repeat(1_048_577));
  appendLog(env, { decision: 'after', why: 'rotate' });
  assert.equal(readFileSync(`${logPath(env)}.1`, 'utf8').length, 1_048_577);
  assert.equal(JSON.parse(readFileSync(logPath(env), 'utf8')).decision, 'after');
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
  assert.equal(isSameProcess({ pid: 7, startTime: '1' }, check(true, null).check), true, 'start time could not be read: counts as the same process (evaluation R2-N4)');
  assert.equal(isSameProcess({ pid: 7, startTime: null }, check(true, '2').check), true, 'old pid file without a start time');
});

test('process start time of this process matches what PowerShell reports for it twice, and a missing pid has none', { skip: process.platform !== 'win32' }, () => {
  const mine = processStartTime(process.pid);
  assert.match(mine ?? '', /^\d+$/);
  assert.equal(processStartTime(process.pid), mine);
  assert.equal(processStartTime(999_999_999), null);
});

test('notifier environment drops Claude Code and visible-agents variables', () => {
  assert.deepEqual(notifierEnv({ PATH: 'p', LOCALAPPDATA: 'l', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', VA_HELPER_ID: 'h', VA_ROOT: 'r' }), { PATH: 'p', LOCALAPPDATA: 'l' });
});

test('wrapper-gone check: cheap check every time, start-time check at most once a minute', () => {
  const dir = tempDir();
  const path = join(dir, 'wrapper.pid');
  let t = 0;
  let alive = true;
  let start = '1';
  let fullChecks = 0;
  const gone = wrapperGoneCheck(path, { alive: () => alive, startTimeOf: () => { fullChecks++; return start; } }, () => t);
  assert.equal(gone(), true, 'no pid file');
  writeAtomic(path, '100 1');
  assert.equal(gone(), false);
  assert.equal(fullChecks, 1);
  t = 30_000;
  start = '2';
  assert.equal(gone(), false, 'within the minute: only the cheap check');
  assert.equal(fullChecks, 1);
  t = 61_000;
  assert.equal(gone(), true, 'recycled pid caught by the next start-time check');
  alive = false;
  assert.equal(gone(), true);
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
  // Pids 100-199 are "alive" and started at time "1"; anything else is dead.
  // Only the cheap alive check is used (evaluation R2-N4): a PowerShell run per child could overrun the Stop hook.
  const check = { alive: (pid: number) => pid >= 100 && pid < 200, startTimeOf: (): string | null => { throw new Error('no start-time lookups here'); } };
  const waiting = waitingOnHelpers(env, check);
  assert.equal(waiting('outer'), false, 'no children folder');
  child('delivered', { answer: 'done', delivered: '', wrapperPid: '100 1' });
  child('closed', { closed: '', wrapperPid: '999 1' });
  child('dead-unwatched', { wrapperPid: '999 1' });
  assert.equal(waiting('outer'), false, 'delivered and closed children, and gone ones nothing is watching, do not count');
  child('answered-not-yet-sent', { answer: 'done', wrapperPid: '102 1' });
  assert.equal(waiting('outer'), true, 'an answer is not delivered until its delivery turn has ended (evaluation F3)');
});

test('a gone child still counts while its guard is running: the guard will report it', () => {
  const env = { LOCALAPPDATA: tempDir() };
  const check = { alive: (pid: number) => pid === 500, startTimeOf: (): string | null => { throw new Error('no start-time lookups here'); } };
  writeFileMkdir(join(helperFiles(env, 'outer').children, 'dead'), '');
  writeFileMkdir(helperFiles(env, 'dead').wrapperPid, '999 1');
  writeFileMkdir(helperFiles(env, 'dead').guardPid, '500 1');
  assert.equal(waitingOnHelpers(env, check)('outer'), true);
  writeFileMkdir(helperFiles(env, 'dead').guardPid, '500 2');
  assert.equal(waitingOnHelpers(env, check)('outer'), true, 'cheap check only: a recycled guard pid still counts (known limit)');
  writeFileMkdir(helperFiles(env, 'dead').guardPid, '501 1');
  assert.equal(waitingOnHelpers(env, check)('outer'), false, 'no guard running');
});

test('child process list: "PID FILETIME" lines; a missing creation time is null, junk is skipped (evaluation CQ1)', () => {
  assert.deepEqual(parseChildProcesses('201 133000000000000000\r\n202 \r\n\r\nx 5\r\n203\n'), [
    { pid: 201, created: '133000000000000000' },
    { pid: 202, created: null },
    { pid: 203, created: null },
  ]);
  assert.deepEqual(parseChildProcesses(''), []);
});

test('helper quiet: not busy, and no activity, transcript or pending write for the period (evaluation B1)', () => {
  const env = { LOCALAPPDATA: tempDir() };
  const h = helperFiles(env, 'q');
  const transcript = join(tempDir(), 't.jsonl');
  writeFileSync(transcript, '');
  writeAtomic(h.answerPending, 'x');
  const old = new Date(Date.now() - 10 * 60_000);
  utimesSync(transcript, old, old);
  utimesSync(h.answerPending, old, old);
  const now = Date.now();
  writeAtomic(h.activity, JSON.stringify({ busy: false, at: now - 6 * 60_000, transcript }));
  assert.equal(helperQuiet(h, 5 * 60_000, now), true);
  assert.equal(helperQuiet(h, 7 * 60_000, now), false);
  writeAtomic(h.activity, JSON.stringify({ busy: true, at: now - 6 * 60_000, transcript }));
  assert.equal(helperQuiet(h, 5 * 60_000, now), false, 'busy');
  writeAtomic(h.activity, JSON.stringify({ busy: false, at: now - 6 * 60_000, transcript }));
  utimesSync(transcript, new Date(now), new Date(now));
  assert.equal(helperQuiet(h, 5 * 60_000, now), false, 'recent transcript write');
  assert.equal(helperQuiet(helperFiles(env, 'none'), 5 * 60_000, now), false, 'no activity file');
});

// Evaluation B2: two children finishing together. C2's message is held until the parent's turn ends, so a
// delivered marker alone does not mean the parent has read it.
test('with the parent\'s transcript, a marked child counts as done only once its message was answered there', () => {
  const env = { LOCALAPPDATA: tempDir() };
  const check = { alive: () => true, startTimeOf: () => '1' };
  for (const id of ['c1', 'c2']) {
    writeFileMkdir(join(helperFiles(env, 'p').children, id), '');
    writeFileMkdir(helperFiles(env, id).wrapperPid, '100 1');
    writeFileMkdir(helperFiles(env, id).delivered, '');
  }
  const peer = (name: string, body: string) => JSON.stringify({ type: 'user', origin: { kind: 'peer', name, body }, message: { role: 'user', content: body } });
  const reply = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'ok' }] } });
  let transcript: string | null = [peer('c1', '10'), reply].join('\n');
  const reads: string[] = [];
  const waiting = waitingOnHelpers(env, check, (path) => { reads.push(path); return transcript; });
  assert.equal(waiting('p', 'C:\t.jsonl'), true, 'c2 delivered, but its message has not reached the parent yet');
  assert.deepEqual(reads, ['C:\t.jsonl']);
  transcript = [peer('c1', '10'), reply, peer('c2', '20')].join('\n');
  assert.equal(waiting('p', 'C:\t.jsonl'), true, 'c2\'s message arrived but has not been answered yet');
  transcript = [peer('c1', '10'), reply, peer('c2', '20'), reply].join('\n');
  assert.equal(waiting('p', 'C:\t.jsonl'), false);
  assert.equal(waiting('p'), false, 'no transcript: the markers alone decide, as before');
  transcript = null;
  assert.equal(waiting('p', 'C:\t.jsonl'), false, 'unreadable transcript: the markers alone decide');
});

test('with the parent\'s transcript, a closed child counts once the guard\'s report was answered', () => {
  const env = { LOCALAPPDATA: tempDir() };
  writeFileMkdir(join(helperFiles(env, 'p').children, 'c3'), '');
  writeFileMkdir(helperFiles(env, 'c3').closed, '');
  const report = JSON.stringify({ type: 'user', origin: { kind: 'peer', name: 'va-scratch-62', body: guardClosedMessage('c3') }, message: { role: 'user', content: 'x' } });
  const reply = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'ok' }] } });
  const check = { alive: () => false, startTimeOf: () => null };
  assert.equal(waitingOnHelpers(env, check, () => '')('p', 'C:\t.jsonl'), true);
  assert.equal(waitingOnHelpers(env, check, () => [report, reply].join('\n'))('p', 'C:\t.jsonl'), false);
});

test('helper quiet: never while a helper it started is still working (evaluation B2 safety net)', () => {
  const env = { LOCALAPPDATA: tempDir() };
  const h = helperFiles(env, 'q2');
  const now = Date.now();
  writeAtomic(h.activity, JSON.stringify({ busy: false, at: now - 6 * 60_000 }));
  assert.equal(helperQuiet(h, 5 * 60_000, now, () => false), true);
  assert.equal(helperQuiet(h, 5 * 60_000, now, () => true), false);
});
