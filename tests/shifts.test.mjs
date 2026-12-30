// Night shifts, hand-over and the night quilt. Pure functions, invented data.
import assert from 'node:assert/strict';
import { DEFAULT_SHIFTS as D, validShifts, nightAt, shiftAt, nextTurn, rest, relay, runs } from '../public/shifts.js';
import { quilt, lastNight } from '../public/quilt.js';
const at = (d, h, m = 0) => new Date(2027, 0, d, h, m).getTime(), H = 3600000, MIN = 60000;
const plan = (x = {}) => ({ ...D, ...x });

// what counts as a plan
assert.ok(validShifts(D));
for (const bad of [null, {}, plan({ on: false }), plan({ from: '25:00' }), plan({ from: '9:00' }), plan({ slots: ['mama'] }), plan({ slots: ['mama', 'papa', 'papa', 'abuela'] })]) { assert.ok(!validShifts(bad)); assert.equal(shiftAt(bad, at(6, 23)), null); assert.equal(nextTurn(bad, at(6, 23), 'papa'), null); }

// the night crosses midnight and belongs to the evening it began
assert.equal(nightAt(D, at(6, 21, 59)), null);
assert.equal(nightAt(D, at(6, 22)).start, at(6, 22));
assert.equal(nightAt(D, at(7, 5, 59)).start, at(6, 22));
assert.equal(nightAt(D, at(7, 6)), null);
assert.equal(nightAt(plan({ from: '00:30' }), at(7, 1)).start, at(7, 0, 30));

// by the plan
let s = shiftAt(D, at(6, 23));
assert.deepEqual([s.role, s.since, s.until, s.first, s.by], ['mama', at(6, 22), at(7, 2), true, null]);
s = shiftAt(D, at(7, 2)); assert.deepEqual([s.role, s.since, s.until, s.first], ['papa', at(7, 2), at(7, 6), false]);
assert.equal(shiftAt(D, at(7, 12)), null);

// handed over early: holds from that minute, and the planned change at 2:00 does not ring again
const early = plan({ last: { at: at(7, 1, 20), by: 'mama', to: 'papa' } });
assert.equal(shiftAt(early, at(7, 1, 17)).role, 'mama');
s = shiftAt(early, at(7, 1, 30)); assert.deepEqual([s.role, s.since, s.until, s.first, s.by], ['papa', at(7, 1, 20), at(7, 6), false, 'mama']);
assert.equal(shiftAt(early, at(7, 3)).role, 'papa');
assert.equal(nextTurn(early, at(7, 1, 30), 'papa'), null);
assert.equal(nextTurn(D, at(7, 1, 30), 'papa'), at(7, 2));
// handed back in the middle of the other's stretch: holds until the plan changes hands
const back = plan({ slots: ['mama', 'papa', 'mama', 'papa'], last: { at: at(7, 0, 40), by: 'papa', to: 'mama' } });
s = shiftAt(back, at(7, 1)); assert.deepEqual([s.role, s.until], ['mama', at(7, 4)]);
assert.equal(shiftAt(back, at(7, 4)).role, 'papa');
assert.equal(nextTurn(back, at(7, 1), 'mama'), null); assert.equal(nextTurn(back, at(7, 1), 'papa'), at(7, 4));
// last night's hand-over means nothing tonight
assert.equal(shiftAt(early, at(7, 23)).role, 'mama'); assert.equal(shiftAt(early, at(8, 3)).by, null);
// by day the phone already knows tonight's turn; whoever starts the night gets no alarm for it
assert.equal(nextTurn(D, at(7, 15), 'papa'), at(8, 2)); assert.equal(nextTurn(D, at(7, 15), 'mama'), null);
// one person covers all night: nothing to hand over by plan
assert.equal(shiftAt(plan({ slots: ['papa', 'papa', 'papa', 'papa'] }), at(7, 1)).until, at(7, 6));
assert.equal(nextTurn(plan({ slots: ['papa', 'papa', 'papa', 'papa'] }), at(6, 20), 'papa'), null);

assert.deepEqual(rest(D), { mama: { hours: 4, pieces: 1 }, papa: { hours: 4, pieces: 1 } });
assert.deepEqual(rest(plan({ slots: ['mama', 'papa', 'mama', 'mama'] })), { mama: { hours: 2, pieces: 1 }, papa: { hours: 6, pieces: 2 } });
assert.equal(runs(D, 0).length, 2);

// what the other one reads (events newest first)
const ev = (type, start, end, x = {}) => ({ type, start, end, ...x });
const desc = (a) => [...a].sort((x, y) => y.start - x.start);
const night = [ev('sleep', at(6, 20, 40), null), ev('bottle', at(7, 1, 10), at(7, 1, 10), { ml: 120 }), ev('pump', at(7, 1, 40), at(7, 1, 40), { ml: 60 }), ev('diaper', at(7, 1, 15), at(7, 1, 15), { kind: 'pee' })];
let r = relay(desc(night));
assert.equal(r.feed.ml, 120); // pumping is not a feed
assert.equal(r.diaper.kind, 'pee'); assert.deepEqual(r.state, { asleep: true, since: at(6, 20, 40) });
r = relay(desc([...night, ev('waking', at(7, 1), at(7, 1, 25))])); assert.deepEqual(r.state, { asleep: true, since: at(7, 1, 25) });
r = relay(desc([...night, ev('waking', at(7, 1, 50), null)])); assert.deepEqual(r.state, { asleep: false, since: at(7, 1, 50) });
assert.deepEqual(relay([]), { feed: null, diaper: null, state: null });

// the quilt
const N = { from: 19 * 60, to: 7 * 60 };
assert.deepEqual(lastNight(at(7, 3), N), { from: at(6, 19), to: at(7, 3), running: true });
assert.deepEqual(lastNight(at(7, 15), N), { from: at(6, 19), to: at(7, 7), running: false });
assert.deepEqual(lastNight(at(7, 15), { from: 0, to: 360 }), { from: at(7, 0), to: at(7, 6), running: false });
const q = quilt([ev('sleep', at(6, 20), at(7, 6, 30)), ev('waking', at(7, 1), at(7, 1, 30)), ev('bottle', at(7, 1, 10), at(7, 1, 10), { ml: 90 }), ev('diaper', at(7, 1, 20), at(7, 1, 20)), ev('sleep', at(6, 13), at(6, 14)), ev('bottle', at(6, 12), at(6, 12), { ml: 90 })], at(7, 9), N);
assert.deepEqual(q.patches.map((p) => p.type), ['sleep', 'food', 'diaper', 'sleep']); // the afternoon stays out
assert.equal(q.sleepMs, 10 * H); assert.equal(q.longestMs, 5 * H); assert.equal(q.feeds, 1); assert.equal(q.diapers, 1);
const nurs = quilt([ev('nursing', at(7, 1), at(7, 1, 10), { side: 'L' }), ev('nursing', at(7, 1, 11), at(7, 1, 20), { side: 'R' })], at(7, 9), N);
assert.equal(nurs.feeds, 1); // switching sides is one feed
assert.equal(quilt([ev('sleep', at(6, 20), null)], at(7, 3), N).sleepMs, 7 * H); // still asleep
assert.equal(quilt([ev('sleep', at(6, 20), null), ev('waking', at(7, 1), null)], at(7, 5), N).sleepMs, 8.5 * H); // a forgotten "back to sleep" costs at most half an hour
assert.equal(quilt([], at(7, 9), N), null);
console.log('ok: shifts, hand-over and quilt');
