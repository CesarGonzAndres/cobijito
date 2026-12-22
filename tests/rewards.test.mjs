import assert from 'node:assert/strict';
import { weeklyDuel, scoreDay, settle, streakOf, emptyState, balance, canBuy, dayKey, DAY_CAP } from '../public/rewards.js';
const at = (k, h, m = 0) => { const [y, mo, d] = k.split('-').map(Number); return new Date(y, mo - 1, d, h, m).getTime(); };
const ev = (k, h, type = 'diaper', by = 'Papá', m = 0) => ({ type, start: at(k, h, m), by });
// cap: logging more never earns more
assert.equal(scoreDay(Array.from({ length: 40 }, (_, i) => ev('2026-12-01', 6 + (i % 14), 'diaper', i % 2 ? 'Mamá' : 'Papá', i))).pts <= DAY_CAP, true);
// double tap within 2 minutes counts once
assert.equal(scoreDay([ev('2026-12-01', 8), { ...ev('2026-12-01', 8), start: at('2026-12-01', 8, 1) }]).parts.entries, 1);
// variety and together bonuses
assert.equal(scoreDay([ev('2026-12-01', 8, 'sleep'), ev('2026-12-01', 9, 'bottle', 'Mamá'), ev('2026-12-01', 10, 'diaper')]).pts, 5 + 3 + 4 + 3);
// settle skips today and is idempotent
let st = emptyState(); const now = at('2026-12-10', 12);
const evs = [ev('2026-12-09', 8), ev('2026-12-10', 8)];
let r = settle(st, evs, now); assert.equal(Object.keys(r.state.days).length, 1); assert.equal(r.state.days['2026-12-09'], 6);
assert.deepEqual(settle(r.state, evs, now).patch, { days: {}, bonus: {}, owned: [] });
// weekly bonus (Mon 2026-11-30 .. Sun 2026-12-06 is over) and streak rest days
const week = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-04', '2026-12-05'].map((k) => ev(k, 9));
r = settle(emptyState(), week, at('2026-12-10', 9)); assert.equal(r.state.bonus['w:2026-11-30'], 20);
// 2 empty days in a week are forgiven, a 3rd breaks the streak
const mk = (keys) => { const s = emptyState(); keys.forEach((k) => { s.days[k] = 5; }); return s; };
assert.equal(streakOf(mk(['2026-12-07', '2026-12-10']), at('2026-12-11', 9)).current, 2); // Dec 8,9 forgiven
assert.equal(streakOf(mk(['2026-12-07', '2026-12-11']), at('2026-12-12', 9)).current, 1); // 3 empty days in the week: broken
assert.equal(streakOf(mk(['2026-12-07', '2026-12-08']), at('2026-12-09', 9)).current, 2); // today empty yet: not broken
// shop
const rich = mk([]); rich.bonus.x = 300; assert.equal(canBuy(rich, 'primeros-sabores'), 'ok'); rich.owned.push('primeros-sabores');
assert.equal(balance(rich), 0); assert.equal(canBuy(rich, 'primeros-sabores'), 'owned'); assert.equal(canBuy(rich, 'alergenos'), 'soon');
const duel = weeklyDuel([ev('2026-12-07', 8, 'diaper', 'Papá'), ev('2026-12-07', 9, 'bottle', 'Mamá'), ev('2026-12-07', 12, 'bottle', 'Mamá'), ev('2026-12-14', 8, 'diaper', 'Papá')], at('2026-12-15', 12));
assert.deepEqual(duel.people.sort(), ['Mamá', 'Papá']); assert.equal(duel.lastWeek['Mamá'], 7); assert.equal(duel.lastWeek['Papá'], 6); assert.equal(duel.thisWeek['Papá'], 0 + 6 - 0);
// bought coins: part of a price is paid from the server wallet; earned balance only drops by the rest
const mix = emptyState(); mix.bonus.x = 100; mix.owned.push('primeros-sabores'); mix.paidSpent = { 'primeros-sabores': 200 };
assert.equal(balance(mix, 0), 0); assert.equal(balance(mix, 50), 50);
assert.equal(canBuy(mix, 'alergenos'), 'soon'); const m2 = emptyState(); m2.bonus.x = 100; assert.equal(canBuy(m2, 'primeros-sabores', 199), 'poor'); assert.equal(canBuy(m2, 'primeros-sabores', 200), 'ok');
console.log('ok: rewards');
