import { test } from 'node:test';
import assert from 'node:assert/strict';
import { helperId, windowName } from '../src/naming.ts';

test('helper name is the first four words of its task plus a random tail', () => {
  assert.equal(helperId('Review the login page changes!', () => '3f2a'), 'review-the-login-page-3f2a');
});

test('empty task falls back to "helper"', () => {
  assert.equal(helperId('  ***  ', () => '3f2a'), 'helper-3f2a');
});

test('long words are trimmed to 40 characters before the tail', () => {
  const id = helperId('a'.repeat(60), () => '3f2a');
  assert.equal(id, `${'a'.repeat(40)}-3f2a`);
});

test('window name comes from the first block of the top-level session id', () => {
  assert.equal(windowName('b19329fd-cedb-4440-b02a-a09b974b9c89'), 'va-b19329fd');
});
