// "What we learned about her": a few plain sentences from THIS baby's own log, each with the number of days it rests on.
// Pure functions, no DOM. Complements pattern.js (it reads feedMs from it, never changes it); no medical claims.
import { median, pattern } from './pattern.js';
const MIN = 60000, HOUR = 60 * MIN;
export const LEARN_DAYS = 14;
const MIN_WAKE = 5; // days needed for a wake window
const MIN_NAPS = 4; // days needed to compare first and last nap
const MIN_NIGHTS = 5;
const dayStart = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
const addDays = (ts, n) => { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); };
const minOfDay = (ts) => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); };

// Returns [{ key, ms | a,b, days }] in display order; empty while nothing has enough data.
export function learned(events, now, night = { from: 19 * 60, to: 7 * 60 }) {
  const from = addDays(dayStart(now), -LEARN_DAYS), today = dayStart(now);
  const isNight = (s) => { const m = minOfDay(s.start); return night.from > night.to ? m >= night.from || m < night.to : m >= night.from && m < night.to; };
  const sleeps = events.filter((e) => e.type === 'sleep' && e.end != null && e.end > e.start).sort((a, b) => a.start - b.start);
  const morning = [], evening = [], byDay = new Map(), nights = new Map();
  for (let i = 0; i < sleeps.length; i++) {
    const s = sleeps[i], prev = sleeps[i - 1];
    if (s.start < from) continue;
    if (isNight(s)) {
      // One night = sleeps whose start, shifted back 12h, falls on the same calendar day.
      const k = dayStart(s.start - 12 * HOUR);
      if (s.end - s.start > (nights.get(k) || 0)) nights.set(k, s.end - s.start);
      const g = prev ? s.start - prev.end : 0;
      if (prev && !isNight(prev) && g > 0 && g < 10 * HOUR) evening.push(g);
    } else {
      const d = dayStart(s.start);
      if (!byDay.has(d)) byDay.set(d, []);
      byDay.get(d).push(s);
      const g = prev ? s.start - prev.end : 0;
      if (prev && isNight(prev) && g > 0 && g < 6 * HOUR) morning.push(g);
    }
  }
  const out = [], p = pattern(events, now, night), n1 = p.byNap && p.byNap[0]; // same numbers as "Plan de hoy"
  if (n1) out.push({ key: 'wakeAM', ms: n1.wakeMs, days: n1.samples });
  else if (morning.length >= MIN_WAKE) out.push({ key: 'wakeAM', ms: median(morning), days: morning.length });
  if (evening.length >= MIN_WAKE) out.push({ key: 'wakePM', ms: median(evening), days: evening.length });
  const firsts = [], lasts = [];
  for (const [d, list] of byDay) if (d < today && list.length >= 2) { firsts.push(list[0].end - list[0].start); lasts.push(list[list.length - 1].end - list[list.length - 1].start); }
  // Only worth saying when the two really differ.
  if (firsts.length >= MIN_NAPS) { const a = n1 ? n1.napMs : median(firsts), b = median(lasts); if (Math.abs(a - b) >= 15 * MIN) out.push({ key: 'naps', a, b, days: firsts.length }); }
  const done = [...nights].filter(([k]) => k < today).map(([, v]) => v); // tonight is still running
  if (done.length >= MIN_NIGHTS) out.push({ key: 'night', ms: median(done), days: done.length });
  if (p.feedMs) out.push({ key: 'feed', ms: p.feedMs, days: LEARN_DAYS });
  return out;
}
