import assert from 'node:assert/strict';
import { upcoming, sleepAdvice } from '../public/rhythm.js';
const M = 60000, H = 60 * M;
const night = { from: 19 * 60, to: 7 * 60 };
const day0 = new Date(2026, 11, 20, 0, 0, 0, 0).getTime();
const at = (h, m = 0) => day0 + h * H + m * M;
const pat = { ready: true, wakeMs: 2 * H, napMs: 1 * H, feedMs: 3 * H, bedMin: 19 * 60 + 30 };

// Awake since 10:00, last feed 10:30 at 11:00: next feed 13:30 (then 16:30), nap at 12:00, bedtime 19:30.
let ev = [{ type: 'sleep', start: at(9), end: at(10) }, { type: 'bottle', start: at(10, 30), end: at(10, 30) }];
let p = upcoming(ev, at(11), night, pat);
assert.deepEqual(p.map((x) => [x.kind, x.at]), [['nap', at(12)], ['feed', at(13, 30)], ['feed', at(16, 30)], ['bed', at(19, 30)]].filter((x) => x[1] - at(11) <= 14 * H));
// Usual time already passed: it sits at "now", flagged late.
p = upcoming(ev, at(14), night, pat);
assert.equal(p.find((x) => x.kind === 'nap').late, true); assert.equal(p.find((x) => x.kind === 'nap').at, at(14));
// Sleeping a nap: nobody knows when she will wake, so no next nap is announced, on time or running long.
ev = [{ type: 'sleep', start: at(12), end: null }];
for (const now of [at(12, 20), at(14)]) {
  p = upcoming(ev, now, night, pat);
  assert.equal(p.some((x) => x.kind === 'nap'), false);
  assert.equal(p.some((x) => x.kind === 'bed'), true);
}
// Night sleep running: no nap and no bedtime.
p = upcoming([{ type: 'sleep', start: at(20), end: null }], at(22), night, pat);
assert.equal(p.some((x) => x.kind === 'nap' || x.kind === 'bed'), false);
// Without a pattern nothing is guessed.
assert.deepEqual(upcoming(ev, at(12, 20), night, { ready: false, wakeMs: null, napMs: null, feedMs: null, bedMin: null }), []);
// Nursing in progress: no feed guess.
assert.equal(upcoming([{ type: 'nursing', start: at(11), end: null }], at(11, 10), night, pat).some((x) => x.kind === 'feed'), false);
// Asleep: a nap past its timer can be ended; a feed that is due waits for her to wake, except for newborns after 4 h.
const now = at(21);
assert.equal(sleepAdvice({ now, feedLate: true, ageDays: 120 }), 'feedOnWake');
assert.equal(sleepAdvice({ now, napDue: at(20), ageDays: 120 }), 'wakeNap');
assert.equal(sleepAdvice({ now, napDue: at(20), feedLate: true, ageDays: 120 }), 'wakeNapFeed');
assert.equal(sleepAdvice({ now, napDue: at(22), ageDays: 120 }), null);
assert.equal(sleepAdvice({ now, lastFeedAt: at(17), ageDays: 20 }), 'wakeFeed');
assert.equal(sleepAdvice({ now, lastFeedAt: at(18), ageDays: 20 }), null);
assert.equal(sleepAdvice({ now, lastFeedAt: at(12), ageDays: 31 }), null);
assert.equal(sleepAdvice({ now, lastFeedAt: at(12), ageDays: null }), null);
assert.equal(sleepAdvice({ now, atNight: true, ageDays: 90 }), 'night');
assert.equal(sleepAdvice({ now, atNight: true, feedLate: true, ageDays: 90 }), 'night');
assert.equal(sleepAdvice({ now, atNight: true, ageDays: 20 }), null);
assert.equal(sleepAdvice({ now, atNight: true, lastFeedAt: at(16), ageDays: 20 }), 'wakeFeed');
console.log('ok: rhythm');
// Sky phase: day between night.to and night.from, night across midnight.
import { phase } from '../public/dayclock.js';
let ph = phase(at(14, 40), night);
assert.equal(ph.day, true); assert.equal(ph.from, at(7)); assert.equal(ph.to, at(19));
ph = phase(at(23, 30), night);
assert.equal(ph.day, false); assert.equal(ph.from, at(19)); assert.equal(ph.to, at(31));
ph = phase(at(3), night);
assert.equal(ph.day, false); assert.equal(ph.from, at(-5)); assert.equal(ph.to, at(7));
console.log('ok: sky phase');
// Bedtime plan with a morning wake-up: while she sleeps the night, the wake row shows the planned time (next morning).
{
  const pw = { ...pat, planned: true, planWakeMin: 8 * 60 };
  const nightSleep = [{ type: 'sleep', start: at(21), end: null }];
  const w = upcoming(nightSleep, at(23), night, pw).find((x) => x.kind === 'wake');
  assert.equal(w.at, at(8) + 24 * H);
  assert.equal(upcoming(nightSleep, at(5) + 24 * H, night, pw).find((x) => x.kind === 'wake').at, at(8) + 24 * H); // after midnight: this morning
  assert.equal(upcoming([{ type: 'sleep', start: at(12), end: null }], at(12, 30), night, pw).some((x) => x.kind === 'wake'), false);
  console.log('ok: rhythm wake plan');
}
