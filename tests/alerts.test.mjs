import assert from 'node:assert/strict';
import { cfg, computeAlerts, napTarget, DEFAULTS, NAP_FALLBACK } from '../public/alerts.js';
import { bandFor, wakeRange, napRef, feedRef, sleepRef, BANDS } from '../public/refs.js';
import { pattern } from '../public/pattern.js';
const M = 60000, H = 60 * M;
const night = { from: 19 * 60, to: 7 * 60 };
const day0 = new Date(2026, 11, 20, 0, 0, 0, 0).getTime();
const at = (d, h, m = 0) => day0 + d * 86400000 + h * H + m * M;

// Defaults: all three are on, but sleepWindow and feed stay quiet until her own pattern is known (checked below).
assert.equal(cfg({}, 'nap').on, true);
assert.equal(cfg({}, 'sleepWindow').on, true);
assert.equal(cfg({}, 'feed').on, true);
// A phone that had the old per-device sleep alert on keeps it, but a family choice wins.
assert.equal(cfg({}, 'sleepWindow', { sleepWindow: true }).on, true);
assert.equal(cfg({ alerts: { sleepWindow: { on: false } } }, 'sleepWindow', { sleepWindow: true }).on, false);
// Bad values fall back or are clamped.
assert.equal(cfg({ alerts: { nap: { margin: 7, minutes: 'x', mode: 'zzz' } } }, 'nap').margin, 0);
assert.equal(cfg({ alerts: { nap: { minutes: 99999, mode: 'custom' } } }, 'nap').minutes, 600);
assert.equal(cfg({ alerts: { nap: { minutes: 1 } } }, 'nap').minutes, 5);

// Reference bands cover every age and are ordered.
assert.equal(bandFor(0).id, 'm0'); assert.equal(bandFor(31).id, 'm1'); assert.equal(bandFor(400).id, 'm12'); assert.equal(bandFor(null), null);
BANDS.forEach((b) => { assert.ok(b.wake[0] < b.wake[1]); assert.ok(b.nap.range[0] <= b.nap.typical && b.nap.typical <= b.nap.range[1]); });
assert.deepEqual(wakeRange(100), { min: 75 * M, max: 150 * M }); // 3-5 months, Cleveland Clinic
assert.equal(feedRef(500), null); assert.equal(sleepRef(50)[1], 14);

// Nap target: custom > her own median (capped at the age ceiling) > age typical > general fallback.
assert.deepEqual(napTarget(cfg({}, 'nap'), 200, null), { ms: 90 * M, source: 'age' });
assert.deepEqual(napTarget(cfg({}, 'nap'), 200, 70 * M), { ms: 70 * M, source: 'pattern' });
assert.equal(napTarget(cfg({}, 'nap'), 200, 300 * M).ms, 120 * M);
assert.deepEqual(napTarget(cfg({}, 'nap'), null, null), { ms: NAP_FALLBACK * M, source: 'default' });
assert.deepEqual(napTarget(cfg({ alerts: { nap: { mode: 'custom', minutes: 45 } } }, 'nap'), 200, 70 * M), { ms: 45 * M, source: 'custom' });

const base = { now: at(0, 12), ageDays: 200, napMs: null, night };
// A daytime nap running: alert at start + age typical (90 min), minus the margin.
let ev = [{ id: 1, type: 'sleep', start: at(0, 12), end: null }];
let a = computeAlerts({ ...base, events: ev, settings: {} });
assert.equal(a.length, 1); assert.equal(a[0].key, 'nap'); assert.equal(a[0].due, at(0, 13, 30)); assert.equal(a[0].at, at(0, 13, 30));
a = computeAlerts({ ...base, events: ev, settings: { alerts: { nap: { margin: 10 } } } });
assert.equal(a[0].at, at(0, 13, 20)); assert.equal(a[0].due, at(0, 13, 30));
// Off means nothing.
assert.equal(computeAlerts({ ...base, events: ev, settings: { alerts: { nap: { on: false } } } }).length, 0);
// A night sleep gets no nap timer.
ev = [{ id: 1, type: 'sleep', start: at(0, 21), end: null }];
assert.equal(computeAlerts({ ...base, now: at(0, 21), events: ev, settings: {} }).length, 0);

// Sleep window: opens at wake + min of the age wake window (120 min at 200 days) minus margin; only when enabled.
ev = [{ id: 1, type: 'sleep', start: at(0, 9), end: at(0, 10) }];
assert.equal(computeAlerts({ ...base, events: ev, settings: {} }).length, 0);
a = computeAlerts({ ...base, events: ev, settings: { alerts: { sleepWindow: { on: true, margin: 15 } } } });
assert.equal(a[0].key, 'sleepWindow'); assert.equal(a[0].due, at(0, 12, 0)); assert.equal(a[0].at, at(0, 11, 45)); assert.equal(a[0].to, at(0, 14, 0));

// Feed: since the last finished feed, at the top of the age interval (240 min), custom minutes override, none without a reference.
ev = [{ id: 1, type: 'bottle', start: at(0, 9), end: at(0, 9), ml: 120 }];
const feedOn = { alerts: { feed: { on: true } } };
assert.equal(computeAlerts({ ...base, events: ev, settings: feedOn })[0].due, at(0, 13));
assert.equal(computeAlerts({ ...base, events: ev, settings: { alerts: { feed: { on: true, mode: 'custom', minutes: 150 } } } })[0].due, at(0, 11, 30));
assert.equal(computeAlerts({ ...base, ageDays: 500, events: ev, settings: feedOn }).length, 0);
assert.equal(computeAlerts({ ...base, ageDays: null, events: ev, settings: feedOn }).length, 0);
// No alert while a breastfeeding session is still running.
assert.equal(computeAlerts({ ...base, events: [...ev, { id: 2, type: 'nursing', start: at(0, 11), end: null }], settings: feedOn }).length, 0);

// Her own nap length comes from "Su patrón" (needs 5 finished daytime naps).
const naps = [];
for (let d = -6; d < 0; d++) naps.push({ id: 'n' + d, type: 'sleep', start: at(d, 13), end: at(d, 14, 10) });
assert.equal(pattern(naps.slice(0, 4), at(0, 12), night).napMs, null);
assert.equal(pattern(naps, at(0, 12), night).napMs, 70 * M);

// Her own pattern drives the feed and sleep-window alerts, with no setting needed.
ev = [{ id: 1, type: 'bottle', start: at(0, 9), end: at(0, 9), ml: 120 }];
a = computeAlerts({ ...base, events: ev, settings: {}, feedMs: 150 * M });
assert.equal(a.length, 1); assert.equal(a[0].due, at(0, 11, 30)); assert.equal(a[0].source, 'pattern');
assert.equal(computeAlerts({ ...base, events: ev, settings: {} }).length, 0); // age numbers alone do not nag
assert.equal(computeAlerts({ ...base, events: ev, settings: { alerts: { feed: { on: false } } }, feedMs: 150 * M }).length, 0);
ev = [{ id: 1, type: 'sleep', start: at(0, 9), end: at(0, 10) }];
a = computeAlerts({ ...base, events: ev, settings: { alerts: { sleepWindow: { margin: 10 } } }, wakeMs: 170 * M });
assert.equal(a[0].due, at(0, 12, 50)); assert.equal(a[0].at, at(0, 12, 40)); assert.equal(a[0].source, 'pattern');

// "Su patrón" also learns the gap between daytime feeds (>= 10 gaps).
const feedsEv = [];
for (let d = -4; d < 0; d++) for (const h of [7, 10, 13, 16, 19]) feedsEv.push({ id: `f${d}${h}`, type: 'bottle', start: at(d, h), ml: 120 });
assert.equal(pattern(feedsEv, at(0, 12), night).feedMs, 3 * H);
assert.equal(pattern(feedsEv.slice(0, 10), at(0, 12), night).feedMs, null);
// Bedtime alert: her usual clock time, only from her pattern, not while a night sleep runs.
a = computeAlerts({ ...base, events: [], settings: { alerts: { bed: { margin: 15 } } }, bedMin: 19 * 60 + 30 });
assert.equal(a.length, 1); assert.equal(a[0].key, 'bed'); assert.equal(a[0].due, at(0, 19, 30)); assert.equal(a[0].at, at(0, 19, 15));
assert.equal(computeAlerts({ ...base, events: [], settings: {} }).length, 0);
assert.equal(computeAlerts({ ...base, now: at(0, 22), events: [{ id: 1, type: 'sleep', start: at(0, 20), end: null }], settings: {}, bedMin: 19 * 60 + 30 }).length, 0);
assert.equal(computeAlerts({ ...base, events: [], settings: { alerts: { bed: { on: false } } }, bedMin: 1170 }).length, 0);
assert.equal(cfg({ alerts: { bed: { mode: 'custom' } } }, 'bed').mode, 'auto');
console.log('ok: alerts');

// ---- Last nap of the day (opt-in): wake early enough to leave awake time before her usual bedtime ----
{
  const { lastNapsByDay } = await import('../public/stats.js');
  const on = { alerts: { lastNap: { on: true } } };
  const p = { now: at(0, 19, 30), ageDays: 100, napMs: 90 * M, wakeMs: 90 * M, bedMin: 22 * 60 + 30, night: { from: 23 * 60, to: 9 * 60 } };
  const run = (h, m, settings) => computeAlerts({ ...p, events: [{ id: 1, type: 'sleep', start: at(0, h, m), end: null }], settings }).find((x) => x.key === 'lastNap');
  // 19:00 nap, usual end 20:30, bed 22:30, awake 1h30: latest end 21:00 is later than 20:30 so nothing to suggest.
  assert.equal(run(19, 0, on), undefined);
  // 20:00 nap would end 21:30; latest end is 21:00 -> suggest 21:00.
  const a = run(20, 0, on); assert.equal(a.due, at(0, 21, 0)); assert.equal(a.bed, at(0, 22, 30));
  // Off by default and when the family says no.
  assert.equal(run(20, 0, {}), undefined); assert.equal(run(20, 0, { alerts: { lastNap: { on: false } } }), undefined);
  // An early-afternoon nap is not the last one (another nap fits before bed).
  assert.equal(run(13, 0, on), undefined);
  // Never sooner than 30 minutes after the nap started.
  assert.equal(computeAlerts({ ...p, bedMin: 21 * 60, events: [{ id: 1, type: 'sleep', start: at(0, 20, 0), end: null }], settings: on }).find((x) => x.key === 'lastNap').due, at(0, 20, 30));
  // Night sleep gets no last-nap alert.
  assert.equal(computeAlerts({ ...p, now: at(0, 23), events: [{ id: 1, type: 'sleep', start: at(0, 23, 30), end: null }], settings: on }).some((x) => x.key === 'lastNap'), false);
  // lastNap never has a custom mode.
  assert.equal(cfg({ alerts: { lastNap: { mode: 'custom' } } }, 'lastNap').mode, 'auto');
  // Summary: last nap per day and the night sleep after it.
  const evs = [
    { type: 'sleep', start: at(0, 10), end: at(0, 11) }, { type: 'sleep', start: at(0, 16), end: at(0, 17, 15) }, { type: 'sleep', start: at(0, 21, 30), end: at(1, 5) },
    { type: 'sleep', start: at(1, 15), end: at(1, 16) },
  ];
  const r = lastNapsByDay(evs, at(1, 18), { from: 19 * 60, to: 7 * 60 }, 3);
  assert.equal(r.length, 2); assert.equal(r[0].end, at(1, 16)); assert.equal(r[0].bed, null);
  assert.equal(r[1].end, at(0, 17, 15)); assert.equal(r[1].ms, 75 * M); assert.equal(r[1].bed, at(0, 21, 30));
}
console.log('ok: last nap');
