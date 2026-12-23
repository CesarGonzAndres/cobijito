import test from 'node:test';
import assert from 'node:assert/strict';
import { dayVsNight } from '../public/stats.js';
const H = 3600000, d = (day, h, m = 0) => new Date(2026, 11, day, h, m).getTime();
const now = d(23, 12);
test('pairs the day naps with the night after: longest stretch and wake-ups', () => {
  const ev = [
    { type: 'sleep', start: d(20, 10), end: d(20, 11, 30) }, { type: 'sleep', start: d(20, 15), end: d(20, 16) },
    { type: 'sleep', start: d(20, 21), end: d(21, 1) }, { type: 'sleep', start: d(21, 1, 30), end: d(21, 6, 30) }, // 4h, wake, 5h
  ];
  const r = dayVsNight(ev, now);
  assert.equal(r.length, 1);
  assert.equal(r[0].napMs, 2.5 * H); assert.equal(r[0].napCount, 2); assert.equal(r[0].longestMs, 5 * H); assert.equal(r[0].wakeups, 1);
});
test('short gaps are one stretch; unfinished night and days without naps are skipped', () => {
  const ev = [
    { type: 'sleep', start: d(21, 10), end: d(21, 11) },
    { type: 'sleep', start: d(21, 21), end: d(22, 1) }, { type: 'sleep', start: d(22, 1, 3), end: d(22, 5) },
    { type: 'sleep', start: d(22, 11), end: d(22, 12) }, { type: 'sleep', start: d(22, 22), end: d(23, 2) },
    { type: 'sleep', start: d(22, 9), end: d(22, 9, 30) },
  ];
  const r = dayVsNight(ev, d(23, 3)); // night of 22 -> 23 not over
  assert.equal(r.length, 1); assert.equal(r[0].longestMs, 8 * H);
  assert.equal(r[0].wakeups, 0); assert.equal(r[0].napMs, 1 * H);
});
test('nothing logged gives no rows', () => assert.deepEqual(dayVsNight([], now), []));
