import assert from 'node:assert/strict';
import { pattern, median, wQuantile } from '../public/pattern.js';
const H = 3600000, M = 60000;
const day0 = new Date(2026, 11, 20, 0, 0, 0, 0).getTime(); // "today"
const now = day0 + 12 * H;
const at = (d, h, m = 0) => day0 + d * 86400000 + h * H + m * M;

assert.equal(median([]), null);
assert.equal(median([5, 1, 3]), 3);
assert.equal(median([1, 2, 3, 10]), 2.5);

// Too little data: "still learning".
assert.equal(pattern([], now).ready, false);
assert.equal(pattern([], now).wakeMs, null);

// 8 days: nap 09:00-10:00 and 13:00-14:00, bedtime 19:30 (night 19:30-06:30). Awake 3h (10->13) and 3h (14->... bed 19:30 is night so not counted).
const ev = [];
let id = 0;
for (let d = -8; d < 0; d++) {
  ev.push({ id: ++id, type: 'sleep', start: at(d, 10), end: at(d, 11) });
  ev.push({ id: ++id, type: 'sleep', start: at(d, 14), end: at(d, 15) });
  ev.push({ id: ++id, type: 'sleep', start: at(d, 19, 30), end: at(d + 1, 7) });
  ev.push({ id: ++id, type: 'bottle', start: at(d, 7), ml: 120 }, { id: ++id, type: 'bottle', start: at(d, 15), ml: 120 });
  ev.push({ id: ++id, type: 'diaper', start: at(d, 8), kind: 'pee' }, { id: ++id, type: 'diaper', start: at(d, 16), kind: 'poo' });
}
// 8 days: 7 morning + 8 midday windows = 15 cycles, already ready; check with 4 days below instead.
const few = ev.filter((e) => e.start >= at(-4, 0));
assert.equal(pattern(few, now).ready, false);

// More days: ready (>=10 cycles).
for (let d = -12; d < -8; d++) {
  ev.push({ id: ++id, type: 'sleep', start: at(d, 10), end: at(d, 11) }, { id: ++id, type: 'sleep', start: at(d, 14), end: at(d, 15) });
  ev.push({ id: ++id, type: 'sleep', start: at(d, 19, 30), end: at(d + 1, 7) });
}
let p = pattern(ev, now);
assert.equal(p.ready, true);
assert.equal(p.wakeMs, 3 * H);
assert.equal(p.napMin, 10 * 60);
assert.equal(p.bedMin, 19 * 60 + 30);
assert.equal(p.bottles.ml, 120);
assert.equal(p.bottles.perDay, 2);
assert.equal(p.bottles.firstMin, 7 * 60);
assert.equal(p.diapers.perDay, 2);

// One atypical day (long 6h window) does not move the median.
const odd = ev.concat([{ id: 900, type: 'sleep', start: at(-1, 16), end: at(-1, 16, 30) }, { id: 901, type: 'sleep', start: at(-1, 22), end: at(-1, 23) }]);
assert.equal(pattern(odd, now).wakeMs, 3 * H);

// Night window that crosses midnight: late bedtimes around 00:00 average sensibly.
const late = [];
for (let d = -12; d < 0; d++) {
  late.push({ type: 'sleep', start: at(d, 10), end: at(d, 11) }, { type: 'sleep', start: at(d, 14), end: at(d, 15) });
  late.push({ type: 'sleep', start: at(d, d % 2 ? 23 : 20), end: at(d + 1, 7) });
}
const bp = pattern(late, now, { from: 19 * 60, to: 7 * 60 }).bedMin;
assert.ok(bp >= 20 * 60 && bp <= 23 * 60, 'bedtime between the real times, got ' + bp);
// bedtimes 23:30 and 00:30 (past midnight) land near midnight, not at noon
const mid = [];
for (let d = -12; d < 0; d++) mid.push({ type: 'sleep', start: at(d, 10), end: at(d, 11) }, { type: 'sleep', start: at(d, 14), end: at(d, 15) }, { type: 'sleep', start: d % 2 ? at(d, 23, 30) : at(d + 1, 0, 30), end: at(d + 1, 7) });
const mb = pattern(mid, now, { from: 19 * 60, to: 7 * 60 }).bedMin;
assert.ok(mb >= 23 * 60 + 30 || mb <= 30, 'near midnight, got ' + mb);

// One nap in the stroller among cribs: it (and the awake windows around it) does not move her pattern.
const base = [];
for (let d = -12; d < 0; d++) base.push({ type: 'sleep', start: at(d, 10), end: at(d, 11), how: 'crib' }, { type: 'sleep', start: at(d, 14), end: at(d, 15), how: 'crib' }, { type: 'sleep', start: at(d, 19, 30), end: at(d + 1, 7) });
const oddNap = base.map((e) => (e.start === at(-3, 14) ? { ...e, end: at(-3, 18), how: 'stroller' } : e)); // 4 h nap, out of the ordinary
const plain = base.map((e) => (e.start === at(-3, 14) ? { ...e, end: at(-3, 18) } : e)); // same nap without a mark
assert.equal(pattern(base, now).usualHow, 'crib');
assert.equal(pattern(oddNap, now).napMs, pattern(base, now).napMs, 'marked oddNap nap leaves the typical length alone');
assert.equal(pattern(oddNap, now).cycles, pattern(base, now).cycles - 1, 'the awake window leading to it is left out (the one after runs into the night)');
assert.equal(pattern(plain, now).usualHow, 'crib');
assert.equal(pattern(plain, now).cycles, pattern(base, now).cycles, 'unmarked naps count as before');
// Too few marks: nothing is excluded.
const two = base.map((e, i) => (i > 1 ? { ...e, how: undefined } : e));
assert.equal(pattern(two, now).usualHow, null);
// per-nap learning also leaves the marked odd nap (and the window after it) out
const bn = pattern(oddNap, now).byNap, bb = pattern(base, now).byNap;
assert.deepEqual(bn && bn[1] && bn[1].napMs, bb && bb[1] && bb[1].napMs, 'byNap ignores the odd nap');
console.log('ok: pattern');

// Per-nap numbers: 1st nap of the day is short after a short morning, 2nd is long. Recent days weigh more.
assert.equal(wQuantile([], 0.5), null);
assert.equal(wQuantile([{ v: 1, w: 1 }, { v: 9, w: 5 }], 0.5), 9);
{
  const e = []; let i = 0;
  for (let d = -10; d < 0; d++) {
    e.push({ id: ++i, type: 'sleep', start: at(d - 1, 19, 30), end: at(d, 7) });
    e.push({ id: ++i, type: 'sleep', start: at(d, 9), end: at(d, 9, 40) }); // 40 min after 2 h awake
    e.push({ id: ++i, type: 'sleep', start: at(d, 13), end: at(d, 15) }); // 2 h after 3h20 awake
  }
  const q = pattern(e, now);
  assert.equal(q.byNap[0].napMs, 40 * M); assert.equal(q.byNap[0].wakeMs, 2 * H);
  assert.equal(q.byNap[1].napMs, 2 * H); assert.equal(q.byNap[1].wakeMs, 3 * H + 20 * M);
  assert.equal(q.byNap[2], null); // no 3rd nap ever logged
  assert.equal(pattern(e.filter((x) => x.start >= at(-3, 0)), now).byNap[0], null); // too few samples
}
