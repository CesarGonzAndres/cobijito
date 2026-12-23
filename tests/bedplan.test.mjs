import assert from 'node:assert/strict';
import { bedPlan, newPlan, validPlan } from '../public/bedplan.js';
const at = (d, h = 12) => new Date(2026, 11, d, h).getTime();
const m = (h, mi = 0) => h * 60 + mi;
// 22:30 -> 20:30, 15 min every 3 days: tonight 22:15, day 3 -> 22:00, ... 8 steps in total.
const p = newPlan(m(22, 30), m(20, 30), at(20));
assert.equal(validPlan(p), true);
let s = bedPlan(p, at(20)); assert.equal(s.min, m(22, 15)); assert.equal(s.done, false); assert.equal(s.daysLeft, 3);
assert.equal(bedPlan(p, at(22)).min, m(22, 15)); assert.equal(bedPlan(p, at(22)).daysLeft, 1);
assert.equal(bedPlan(p, at(23)).min, m(22, 0));
assert.equal(bedPlan(p, at(20 + 3 * 7)).min, m(20, 30)); // 8th step reached
s = bedPlan(p, at(20 + 3 * 7)); assert.equal(s.done, true); assert.equal(s.daysLeft, 0);
assert.equal(bedPlan(p, at(20 + 60)).min, m(20, 30)); // never past the target
// A last step that would overshoot lands on the target: 22:30 -> 21:50 in 15 min steps -> 22:15, 22:00, 21:50.
const q = newPlan(m(22, 30), m(21, 50), at(20));
assert.deepEqual([20, 23, 26, 29].map((d) => bedPlan(q, at(d)).min), [m(22, 15), m(22, 0), m(21, 50), m(21, 50)]);
// Crosses midnight: 00:30 -> 23:30 goes earlier through 00:15, 00:00, 23:45.
const w = newPlan(m(0, 30), m(23, 30), at(20), { every: 2 });
assert.deepEqual([20, 22, 24, 26].map((d) => bedPlan(w, at(d)).min), [m(0, 15), m(0, 0), m(23, 45), m(23, 30)]);
// Later direction works too, and bad plans are ignored.
assert.equal(bedPlan(newPlan(m(19), m(20), at(20)), at(20)).min, m(19, 15));
assert.equal(bedPlan(null, at(20)), null); assert.equal(bedPlan({ ...p, step: 7 }, at(20)), null); assert.equal(bedPlan({ ...p, target: p.start }, at(20)), null);
console.log('ok: bedplan');
// Morning wake-up moves with the same steps: 09:30 -> 07:30 while bedtime goes 22:30 -> 20:30.
{
  const wp = newPlan(m(22, 30), m(20, 30), at(20), { wStart: m(9, 30), wTarget: m(8, 0) });
  assert.equal(validPlan(wp), true);
  const a = bedPlan(wp, at(20)); assert.equal(a.min, m(22, 15)); assert.equal(a.wake.min, m(9, 15)); assert.equal(a.wake.done, false);
  const c = bedPlan(wp, at(23)); assert.equal(c.wake.min, m(9, 0));
  const d = bedPlan(wp, at(35)); assert.equal(d.wake.min, m(8, 0)); assert.equal(d.wake.done, true); assert.equal(d.done, false); // wake goal reached, bed still moving
  assert.equal(bedPlan(wp, at(20 + 21)).done, true);
  assert.equal(bedPlan(newPlan(m(22, 30), m(20, 30), at(20)), at(20)).wake, null);
  assert.equal(validPlan({ ...wp, wTarget: wp.wStart }), false); assert.equal(validPlan({ ...wp, wTarget: undefined }), false);
  console.log('ok: bedplan wake');
}
