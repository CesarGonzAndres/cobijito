import test from "node:test";
import assert from "node:assert/strict";

test('longest stretch counts a night that began before midnight, clipped to the period', async () => {
  const { periodStats } = await import('../public/stats.js');
  const H = 3600000, day = new Date(2026, 11, 23).getTime(), now = day + 22 * H;
  const ev = [{ type: 'sleep', start: day - 3 * H, end: day + 1.5 * H }, { type: 'sleep', start: day + 9 * H, end: day + 11 * H }];
  assert.equal(periodStats(ev, day, day + 24 * H, now).sleep.longestMs, 4.5 * H);
});
