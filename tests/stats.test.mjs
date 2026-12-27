import test from "node:test";
import assert from "node:assert/strict";

test('longest stretch counts a night that began before midnight, clipped to the period', async () => {
  const { periodStats } = await import('../public/stats.js');
  const H = 3600000, day = new Date(2026, 11, 23).getTime(), now = day + 22 * H;
  const ev = [{ type: 'sleep', start: day - 3 * H, end: day + 4.5 * H }, { type: 'sleep', start: day + 9 * H, end: day + 11 * H }];
  assert.equal(periodStats(ev, day, day + 24 * H, now).sleep.longestMs, 4.5 * H);
});

// Awake time in the night (type 'waking') is not sleep; an open one counts at most 30 min
{
  const { sleepToday: st, awakeCut } = await import('../public/stats.js');
  const H = 3600000, M = 60000, d0 = new Date(2026, 11, 22).getTime(), now = d0 + 6 * H;
  const night = { from: 19 * 60, to: 7 * 60 };
  const ev = [{ type: 'sleep', start: d0 + 1 * H, end: null }, { type: 'waking', start: d0 + 3 * H, end: d0 + 3 * H + 20 * M }, { type: 'waking', start: d0 + 5 * H, end: null }];
  const cut = awakeCut(ev, d0, d0 + 24 * H, now, night);
  assert.equal(cut.total, 50 * M); // 20 min + the open one capped at 30
  assert.equal(st(ev, now, night).totalMs, 5 * H - 50 * M);
}
