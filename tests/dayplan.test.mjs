import assert from 'node:assert/strict';
import { dayPlan } from '../public/dayplan.js';
const H = 3600000, M = 60000, d0 = new Date(2026, 11, 22).getTime(), at = (h, m = 0) => d0 + h * H + m * M;
const night = { from: 19 * 60, to: 7 * 60 };
const pat = { ready: true, wakeMs: 90 * M, napMs: 60 * M, bedMin: 20 * 60 }; // wake 90 min, nap 60 min, bed 20:00
const base = [{ id: 'n0', type: 'sleep', start: at(-2), end: at(7) }];
const plan = (events, now, p = pat) => dayPlan({ events, now, night, pat: p, ageDays: 100 });
const sum = (r) => r.rows.map((x) => `${x.kind}${x.n || ''}:${x.state}:${new Date(x.start).getHours()}:${String(new Date(x.start).getMinutes()).padStart(2, '0')}`).join(' ');

// morning: woke at 7, naps counted from wake-up, bedtime at the end
let r = plan(base, at(8));
assert.equal(sum(r), 'wake:done:7:00 nap1:next:8:30 nap2:next:11:00 nap3:next:13:30 nap4:next:16:00 bed:next:20:00');
// she woke later (9:00): the whole day moves, and the naps that no longer fit before bed drop
r = plan([{ id: 'n0', type: 'sleep', start: at(-1), end: at(9) }], at(9, 30));
assert.equal(sum(r), 'wake:done:9:00 nap1:next:10:30 nap2:next:13:00 nap3:next:15:30 bed:next:20:00');
// a nap in progress: counts from when it should end
r = plan([...base, { id: 'a', type: 'sleep', start: at(9), end: null }], at(9, 20));
assert.equal(sum(r), 'wake:done:7:00 nap1:now:9:00 nap2:next:11:30 nap3:next:14:00 nap4:next:16:30 bed:next:20:00');
// a nap running long (2 h, usual 1 h): the next one counts from now, not from when she "should" have woken
r = plan([...base, { id: 'a', type: 'sleep', start: at(9), end: null }], at(11));
assert.equal(sum(r), 'wake:done:7:00 nap1:now:9:00 nap2:next:12:30 nap3:next:15:00 nap4:next:17:30 bed:next:20:00');
// done nap, next one late: sits at "now" and is flagged
r = plan([...base, { id: 'a', type: 'sleep', start: at(9), end: at(10) }], at(13, 0));
assert.equal(r.rows.find((x) => x.state === 'next').late, true);
assert.equal(r.rows.find((x) => x.state === 'next').start, at(13, 0));
// gradual plan moves bedtime earlier: pat.bedMin 18:00 drops the last nap
r = plan(base, at(8), { ...pat, bedMin: 18 * 60 });
assert.equal(r.rows.at(-1).start, at(18, 0)); assert.equal(r.rows.filter((x) => x.kind === 'nap').length, 3);
// asleep for the night -> nothing
assert.equal(plan([...base, { id: 'z', type: 'sleep', start: at(20), end: null }], at(21)), null);
// no pattern yet: falls back to the age reference
r = plan(base, at(8), { ready: false, bedMin: null });
assert.equal(r.source, 'age'); assert.ok(r.rows.some((x) => x.kind === 'nap' && x.state === 'next'));
// nothing logged at all -> nothing
assert.equal(dayPlan({ events: [], now: at(10), night, pat: { ready: false }, ageDays: null }), null);
// own numbers per nap: 1st nap after 2 h awake (40 min), 2nd after 3 h (2 h); spread shows as a range on the first upcoming nap
const slot = (w, lo, hi, nap) => ({ wakeMs: w * M, wakeLo: lo * M, wakeHi: hi * M, napMs: nap * M, napLo: nap * M, napHi: nap * M });
r = plan(base, at(7, 30), { ...pat, byNap: [slot(120, 105, 135, 40), slot(180, 180, 180, 120), null, null, null] });
assert.equal(sum(r).startsWith('wake:done:7:00 nap1:next:9:00 nap2:next:12:40 '), true);
assert.equal(r.rows.find((x) => x.n === 1).lo, at(8, 45)); assert.equal(r.rows.find((x) => x.n === 1).hi, at(9, 15));
assert.equal(r.rows.find((x) => x.n === 2).lo != null, true); // spread carries on
// narrow spread (< 20 min) shows a single time
r = plan(base, at(7, 30), { ...pat, byNap: [slot(120, 115, 125, 40), null, null, null, null] });
assert.equal(r.rows.find((x) => x.n === 1).lo, undefined);
console.log('dayplan ok');
