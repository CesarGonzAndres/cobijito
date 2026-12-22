import test from 'node:test';
import assert from 'node:assert/strict';
import { sleepToday } from '../public/stats.js';
const H = 3600000;
test('total sleep today separates naps from night sleep', () => {
  const now = new Date(2026, 11, 22, 15, 0).getTime(), d = (h, m = 0) => new Date(2026, 11, 22, h, m).getTime();
  const ev = [
    { type: 'sleep', start: new Date(2026, 11, 21, 21).getTime(), end: d(6) },      // night, 6h count today
    { type: 'sleep', start: d(9), end: d(10, 30) },                                  // nap 1.5h
    { type: 'sleep', start: d(13), end: null },                                      // nap running 2h
    { type: 'bottle', start: d(8), end: null },
  ];
  const s = sleepToday(ev, now);
  assert.equal(s.totalMs, 9.5 * H); assert.equal(s.napMs, 3.5 * H); assert.equal(s.napCount, 2);
});
