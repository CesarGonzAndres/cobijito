// The night as a patchwork: every stretch of sleep, feed and diaper of the last night, in order. Pure, from what is already logged.
import { WAKING_CAP } from './stats.js';
const MIN = 60000, DAY = 86400000;
const at = (ts, min) => { const d = new Date(ts); d.setHours(0, min, 0, 0); return d.getTime(); };

// The latest night that already began: { from, to } (to = now while it is running). night = minutes since midnight, see stats.nightOf.
export function lastNight(now, night) {
  for (const day of [now, now - DAY]) {
    const from = at(day, night.from); if (from > now) continue;
    const to = night.from < night.to ? at(from, night.to) : at(from + DAY, night.to);
    return { from, to: Math.min(to, now), running: now < to };
  }
  return null;
}
// { from, to, running, patches: [{ type, at, ms?, e? }], sleepMs, longestMs, feeds, diapers } or null when nothing was logged that night.
export function quilt(events, now, night) {
  const n = lastNight(now, night); if (!n) return null;
  const patches = [], wakings = events.filter((e) => e.type === 'waking').map((w) => [w.start, w.end ?? Math.min(now, w.start + WAKING_CAP)]).sort((a, b) => a[0] - b[0]);
  for (const s of events) {
    if (s.type !== 'sleep') continue;
    let a = Math.max(s.start, n.from); const z = Math.min(s.end ?? now, n.to);
    if (z - a < MIN) continue;
    for (const [w0, w1] of wakings) { // awake in the middle: the piece of sleep is cut in two
      if (w1 <= a || w0 >= z) continue;
      if (w0 - a >= MIN) patches.push({ type: 'sleep', at: a, ms: w0 - a });
      a = Math.min(z, w1);
    }
    if (z - a >= MIN) patches.push({ type: 'sleep', at: a, ms: z - a });
  }
  const sleeps = patches.map((p) => p.ms);
  let feeds = 0, diapers = 0, lastFeed = -Infinity;
  for (const e of [...events].sort((x, y) => x.start - y.start)) {
    if (e.start < n.from || e.start > n.to) continue;
    if (e.type === 'nursing' || e.type === 'bottle') { if (e.type === 'bottle' || e.start - lastFeed >= 5 * MIN) feeds++; if (e.type === 'nursing') lastFeed = e.end ?? now; patches.push({ type: 'food', at: e.start, e }); } // a side switch is still one feed
    else if (e.type === 'diaper') { diapers++; patches.push({ type: 'diaper', at: e.start, e }); }
  }
  if (!patches.length) return null;
  patches.sort((x, y) => x.at - y.at);
  return { ...n, patches, sleepMs: sleeps.reduce((x, y) => x + y, 0), longestMs: Math.max(0, ...sleeps), feeds, diapers };
}
