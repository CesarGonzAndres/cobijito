import assert from 'node:assert/strict';
import { sleepLabels, windowNumber, morningWake } from '../public/naps.js';
const H = 3600000, d0 = new Date(2026, 11, 22).getTime(), at = (h, m = 0) => d0 + h * H + m * 60000;
const night = { from: 19 * 60, to: 7 * 60 };
const sl = [
  { id: 'n0', start: at(-2), end: at(9) },            // yesterday 22:00 -> 09:00 (night)
  { id: 'a', start: at(11), end: at(12, 30) },
  { id: 'b', start: at(15), end: at(15, 40) },
  { id: 'n1', start: at(22, 30), end: null },        // tonight, running
];
const L = sleepLabels(sl, night, at(23));
assert.deepEqual(L.get('n0'), { kind: 'night' });
assert.deepEqual(L.get('a'), { kind: 'nap', n: 1 });
assert.deepEqual(L.get('b'), { kind: 'nap', n: 2 });
assert.deepEqual(L.get('n1'), { kind: 'night' });
assert.equal(windowNumber(L.get('n0')), 1); // morning window
assert.equal(windowNumber(L.get('a')), 2);
assert.equal(windowNumber(L.get('b')), 3);
// numbering restarts the next day
const L2 = sleepLabels([...sl.slice(0, 3), { id: 'n1', start: at(22, 30), end: at(33) }, { id: 'c', start: at(35), end: at(36) }], night, at(40));
assert.deepEqual(L2.get('c'), { kind: 'nap', n: 1 });
// morning wake: shown after the night sleep ended, hidden while asleep
assert.equal(morningWake(sl.slice(0, 3), night, at(14)), at(9));
assert.equal(morningWake(sl, night, at(23)), null);
assert.equal(morningWake(sl.slice(0, 1), night, at(9) + 20 * H), null);
console.log('naps ok');
