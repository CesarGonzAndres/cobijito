// Family alert settings and the times they fire. Pure functions (no DOM), so they are easy to test.
// Gentle by design: every alert can be turned off, nothing is a diagnosis, and only the nap timer is on by default.
import { wakeRange, napRef, feedRef } from './refs.js';
import { nightOverlap } from './stats.js';
const MIN = 60000;

// sleepWindow and feed are on by default but stay quiet until her OWN pattern is known (or the family switched them on
// themselves), so a new family is not nagged with generic age numbers.
export const KEYS = ['nap', 'lastNap', 'sleepWindow', 'feed', 'bed'];
export const MARGINS = [0, 5, 10, 15, 30]; // minutes BEFORE the target time
export const DEFAULTS = {
  nap: { on: true, mode: 'auto', minutes: 90, margin: 0 }, // when to wake her from a nap
  sleepWindow: { on: true, mode: 'auto', minutes: 120, margin: 0 }, // when her next sleep window opens
  feed: { on: true, mode: 'auto', minutes: 180, margin: 0 }, // time since the last feed
  bed: { on: true, mode: 'auto', minutes: 0, margin: 0 }, // her usual bedtime (only from her own pattern, no custom time)
  lastNap: { on: false, mode: 'auto', minutes: 0, margin: 0 }, // OFF until the family turns it on: wake the last nap early enough to leave time before bed
};
export const NAP_FALLBACK = 90;
export const MIN_LAST_NAP = 30 * MIN; // never suggest waking a nap sooner than this after it started

// The last nap of the day: when it would still be fine to let it run, so there is awake time left before bed.
// Arithmetic on HER usual bedtime and awake time only: no claim about what a late nap does to the night.
// Returns null when this is not the last nap or the usual end of the nap already leaves enough time.
export function lastNapPlan({ start, napDue, bedMin, night, wakeMs, ageDays }) {
  const bedAt = bedMin != null ? bedMin : night?.from;
  if (bedAt == null) return null;
  const d = new Date(start); d.setHours(0, 0, 0, 0);
  let bed = d.getTime() + bedAt * MIN;
  if (bed <= start) bed += 24 * 60 * MIN;
  const r = wakeRange(ageDays), awake = wakeMs || (r ? r.min : 60 * MIN);
  if (napDue + 2 * awake + 30 * MIN <= bed) return null; // another nap still fits before bed, so this is not the last one
  const limit = bed - awake; // latest end that still leaves one awake window before bed
  if (napDue <= limit) return null;
  return { due: Math.max(limit, start + MIN_LAST_NAP), bed, awake };
} // minutes, when there is neither a birth date nor enough of her own naps

// settings.alerts holds what the family changed; anything missing falls back to the default. `legacy` keeps the old
// per-phone "alert me when it is time to sleep" switch working for people who already had it on.
export function cfg(settings, key, legacy = {}) {
  const base = { ...DEFAULTS[key] };
  const c = { ...base, ...(settings?.alerts?.[key] || {}) };
  c.margin = MARGINS.includes(+c.margin) ? +c.margin : 0;
  c.minutes = Math.min(600, Math.max(5, Math.round(+c.minutes) || base.minutes));
  c.mode = c.mode === 'custom' && key !== 'bed' && key !== 'lastNap' ? 'custom' : 'auto';
  c.on = !!c.on;
  return c;
}

// How long this nap should last before waking her: her own typical nap if there is enough data, else the age reference.
// Her own median never goes above the top of the age range.
export function napTarget(c, ageDays, napMs) {
  const ref = napRef(ageDays);
  if (c.mode === 'custom') return { ms: c.minutes * MIN, source: 'custom' };
  if (napMs) return { ms: ref ? Math.min(napMs, ref.max) : napMs, source: 'pattern' };
  if (ref) return { ms: ref.typical, source: 'age' };
  return { ms: NAP_FALLBACK * MIN, source: 'default' };
}

// events: any order. Returns the alerts that apply right now: { key, due, at } with at = due - margin.
// `due` is the moment the thing is suggested; `at` is when the phone should speak up.
export function computeAlerts({ events, settings, now, ageDays, napMs, wakeMs, feedMs, bedMin, bedPlanned = false, night, legacy = {} }) {
  const out = [];
  const byNew = [...events].sort((a, b) => b.start - a.start);
  const sleepRun = byNew.find((e) => e.type === 'sleep' && e.end == null);
  const lastSleep = byNew.find((e) => e.type === 'sleep' && e.end != null);
  const add = (key, due, extra = {}) => {
    const c = cfg(settings, key, legacy);
    const chosen = settings?.alerts?.[key]?.on !== undefined || (key === 'sleepWindow' && legacy.sleepWindow); // the family decided
    if (c.on && (chosen || key === 'nap' || extra.source === 'pattern' || extra.source === 'custom' || extra.source === 'plan')) out.push({ key, due, at: due - c.margin * MIN, margin: c.margin, ...extra });
  };

  if (sleepRun) {
    const isNight = nightOverlap(sleepRun.start, sleepRun.start + MIN, night) > 0;
    if (!isNight) {
      const tg = napTarget(cfg(settings, 'nap', legacy), ageDays, napMs), napDue = sleepRun.start + tg.ms;
      add('nap', napDue, { source: tg.source, ms: tg.ms });
      const lp = lastNapPlan({ start: sleepRun.start, napDue, bedMin, night, wakeMs, ageDays });
      if (lp && lp.due < napDue) add('lastNap', lp.due, { ms: lp.due - sleepRun.start, bed: lp.bed, source: bedMin != null ? 'pattern' : 'default' });
    }
  } else if (lastSleep) {
    const c = cfg(settings, 'sleepWindow', legacy), r = wakeRange(ageDays);
    const own = c.mode === 'auto' && wakeMs;
    const from = c.mode === 'custom' ? lastSleep.end + c.minutes * MIN : own ? lastSleep.end + wakeMs : r ? lastSleep.end + r.min : null;
    const to = c.mode === 'custom' ? from : own ? from + 30 * MIN : r ? lastSleep.end + r.max : null;
    if (from) add('sleepWindow', from, { to, source: c.mode === 'custom' ? 'custom' : own ? 'pattern' : 'age' });
  }
  const food = byNew.find((e) => (e.type === 'nursing' || e.type === 'bottle') && e.end != null);
  if (food && !byNew.some((e) => e.type === 'nursing' && e.end == null)) {
    const c = cfg(settings, 'feed', legacy), r = feedRef(ageDays);
    const own = c.mode === 'auto' && feedMs;
    const gap = c.mode === 'custom' ? c.minutes * MIN : own ? feedMs : r ? r.max : null;
    if (gap) add('feed', food.start + gap, { since: food.start, source: c.mode === 'custom' ? 'custom' : own ? 'pattern' : 'age' });
  }
  // Bedtime: her usual clock time (from her pattern), today or tomorrow, unless she is already in a night sleep.
  if (bedMin != null && !(sleepRun && nightOverlap(sleepRun.start, sleepRun.start + MIN, night) > 0)) {
    const d = new Date(now); d.setHours(0, 0, 0, 0);
    let bed = d.getTime() + bedMin * MIN;
    if (bed < now - 60 * MIN) bed += 24 * 60 * MIN;
    add('bed', bed, { source: bedPlanned ? 'plan' : 'pattern' });
  }
  return out;
}
