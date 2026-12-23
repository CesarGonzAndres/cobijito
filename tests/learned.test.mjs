import assert from 'node:assert/strict';
import { learned } from '../public/learned.js';
const H = 3600000, M = 60000;
const day0 = new Date(2026, 11, 20, 0, 0, 0, 0).getTime(), now = day0 + 12 * H;
const at = (d, h, m = 0) => day0 + d * 86400000 + h * H + m * M;
assert.deepEqual(learned([], now), []);
const ev = []; let id = 0;
for (let d = -10; d < 0; d++) {
  // night 19:30 -> 06:30 (with a wake at 02:00: two parts, longest 6h30 -> 02:30..., keep simple), morning wake 1h20 before nap 1
  ev.push({ id: ++id, type: 'sleep', start: at(d - 1, 19, 30), end: at(d, 2) }, { id: ++id, type: 'sleep', start: at(d, 3), end: at(d, 6, 30) });
  ev.push({ id: ++id, type: 'sleep', start: at(d, 7, 50), end: at(d, 9, 20) }); // 1h30 first nap, 1h20 after wake
  ev.push({ id: ++id, type: 'sleep', start: at(d, 14), end: at(d, 14, 40) }); // 40m last nap
  ev.push({ id: ++id, type: 'sleep', start: at(d, 19, 30), end: at(d + 1, 2) });
}
const l = learned(ev, now), by = Object.fromEntries(l.map((x) => [x.key, x]));
assert.equal(by.wakeAM.ms, 80 * M);
assert.equal(by.wakePM.ms, (19.5 - 14 - 2 / 3) * H);
assert.equal(by.naps.a, 90 * M); assert.equal(by.naps.b, 40 * M);
assert.equal(by.night.ms, 6.5 * H);
assert.ok(by.wakeAM.days >= 5);
console.log('learned ok');
