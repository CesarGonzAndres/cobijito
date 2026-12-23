// "Plan de hoy": the whole day in one list: when she woke, the naps so far, the naps and bedtime that probably come next.
// Pure functions, no DOM. Everything ahead is counted from the last time she woke up, so it moves by itself when she wakes
// earlier or later. Bedtime stays where it is (her pattern, or the gradual plan when one is running) and naps that no longer
// fit before it drop off. A guess from what was logged, never a diagnosis.
import { isNightSleep } from './naps.js';
import { wakeRange, napRef } from './refs.js';
const MIN = 60000, HOUR = 60 * MIN;
export const MAX_NAPS = 6;
const dayStart = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };

// events: all events. night: { from, to } minutes. pat: pattern() result (bedMin may come from the bedtime plan).
// Returns null when there is nothing sensible to show, else { rows, source } with
// rows = [{ kind: 'wake'|'nap'|'bed', state: 'done'|'now'|'next', start, end?, n? , late? }] in time order and
// source = 'pattern' | 'age' (what the estimated times lean on).
export function dayPlan({ events, now, night, pat, ageDays }) {
  const sleeps = events.filter((e) => e.type === 'sleep').sort((a, b) => a.start - b.start);
  const run = sleeps.find((s) => s.end == null);
  if (run && isNightSleep(run, night, now)) return null; // asleep for the night: nothing left to plan today
  const nights = sleeps.filter((s) => s.end != null && isNightSleep(s, night, now) && s.end <= now);
  const lastNight = nights[nights.length - 1];
  const floor = lastNight && now - lastNight.end < 18 * HOUR ? lastNight.end : dayStart(now);
  const rows = [];
  if (lastNight && floor === lastNight.end) rows.push({ kind: 'wake', state: 'done', start: lastNight.end });
  let n = 0, awakeFrom = floor === lastNight?.end ? lastNight.end : null;
  for (const s of sleeps) {
    if (s.start < floor || isNightSleep(s, night, now)) continue;
    n++;
    rows.push({ kind: 'nap', state: s.end == null ? 'now' : 'done', start: s.start, end: s.end ?? undefined, n });
    if (s.end != null) awakeFrom = s.end;
  }

  const wr = wakeRange(ageDays), nr = napRef(ageDays);
  const ownWake = pat?.ready && pat.wakeMs, wake = ownWake || (wr ? (wr.min + wr.max) / 2 : null);
  const napLen = pat?.napMs || nr?.typical || 90 * MIN;
  const bedMin = pat?.bedMin != null ? pat.bedMin : night.from;
  let bed = dayStart(now) + bedMin * MIN;
  if (bed < now - HOUR && !(awakeFrom != null && bed < awakeFrom)) bed += 24 * HOUR; // today's bedtime long gone: aim at the next one
  const source = ownWake ? 'pattern' : 'age';
  if (!wake) return rows.length ? finish(rows, source) : null;

  // Where the next stretch of awake time ends: when the current nap is expected to end, or when she last woke.
  const run0 = rows.find((r) => r.state === 'now');
  if (run0) awakeFrom = run0.start + napLen;
  if (awakeFrom == null) return rows.length ? finish(rows, source) : null; // no wake-up known yet: nothing to count from
  let first = true;
  while (n < MAX_NAPS) {
    const at = awakeFrom + wake;
    if (at + napLen + wake > bed) break; // another nap would leave too little awake time before bedtime
    n++;
    rows.push({ kind: 'nap', state: 'next', start: Math.max(at, now), end: Math.max(at, now) + napLen, n, late: first && at < now - 5 * MIN });
    awakeFrom = Math.max(at, now) + napLen; first = false;
  }
  rows.push({ kind: 'bed', state: 'next', start: Math.max(bed, now), late: bed < now - 5 * MIN });
  return finish(rows, source);
}
const finish = (rows, source) => ({ rows, source });
