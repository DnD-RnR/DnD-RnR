import test from 'node:test';
import assert from 'node:assert/strict';
import { planSnapshots } from './snapshots.mjs';

const now = 100 * 60 * 60 * 1000, hours = count => now - count * 60 * 60 * 1000;
const copy = (id, age, reason = 'session-end', change = {}) => ({ id, createdAt: hours(age), reason, sha256: id, verified: true, ...change });
const removed = (...copies) => planSnapshots(copies, now).remove.map(({ id }) => id).sort();

test('five verified copies stay and changes between sessions share one place', () => {
  const sessions = ['a', 'b', 'c', 'd', 'e'].map((id, i) => copy(id, 50 + i));
  assert.deepEqual(removed(...sessions), []);
  assert.deepEqual(removed(...sessions, copy('new', 1)), ['e']);
  assert.deepEqual(removed(...sessions, copy('day1', 3, 'changes'), copy('day2', 2, 'changes'), copy('day3', 1, 'changes')), ['day1', 'day2', 'e']);
});

test('the same data made by several servers counts once', () => {
  assert.deepEqual(removed(copy('a', 3, 'release', { sha256: 'x' }), copy('b', 2, 'release', { sha256: 'x' }), copy('c', 5)), ['a']);
});

test('an unverified copy never replaces a good one and may still be in progress', () => {
  const failed = { verified: false }, sessions = ['a', 'b', 'c', 'd', 'e'].map((id, i) => copy(id, 50 + i));
  assert.deepEqual(removed(...sessions, copy('x', 0.5, 'release', failed), copy('y', 0.2, 'release', failed)), []);
  assert.deepEqual(removed(...sessions, copy('x', 3, 'release', failed), copy('y', 2, 'release', failed)), ['x']);
});
