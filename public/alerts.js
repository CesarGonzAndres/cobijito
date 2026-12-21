// Family alert settings and the times they fire. Pure functions (no DOM), so they are easy to test.
// Gentle by design: every alert can be turned off, nothing is a diagnosis, and only the nap timer is on by default.
import { wakeRange, napRef, feedRef } from './refs.js';
import { nightOverlap } from './stats.js';
const MIN = 60000;

export const KEYS = ['nap', 'sleepWindow', 'feed'];
export const MARGINS = [0, 5, 10, 15, 30]; // minutes BEFORE the target time
export const DEFAULTS = {
  nap: { on: true, mode: 'auto', minutes: 90, margin: 0 }, // when to wake her from a nap
  sleepWindow: { on: false, mode: 'auto', minutes: 120, margin: 0 }, // when her next sleep window opens
  feed: { on: false, mode: 'auto', minutes: 180, margin: 0 }, // time since the last feed
};
export const NAP_FALLBACK = 90; // minutes, when there is neither a birth date nor enough of her own naps

// settings.alerts holds what the family changed; anything missing falls back to the default. `legacy` keeps the old
// per-phone "alert me when it is time to sleep" switch working for people who already had it on.
export function cfg(settings, key, legacy = {}) {
  const base = { ...DEFAULTS[key], ...(key === 'sleepWindow' && legacy.sleepWindow ? { on: true } : {}) };
  const c = { ...base, ...(settings?.alerts?.[key] || {}) };
  c.margin = MARGINS.includes(+c.margin) ? +c.margin : 0;
  c.minutes = Math.min(600, Math.max(5, Math.round(+c.minutes) || base.minutes));
  c.mode = c.mode === 'custom' ? 'custom' : 'auto';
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
export function computeAlerts({ events, settings, now, ageDays, napMs, night, legacy }) {
  const out = [];
  const byNew = [...events].sort((a, b) => b.start - a.start);
  const sleepRun = byNew.find((e) => e.type === 'sleep' && e.end == null);
  const lastSleep = byNew.find((e) => e.type === 'sleep' && e.end != null);
  const add = (key, due, extra = {}) => { const c = cfg(settings, key, legacy); if (c.on) out.push({ key, due, at: due - c.margin * MIN, margin: c.margin, ...extra }); };

  if (sleepRun) {
    const isNight = nightOverlap(sleepRun.start, sleepRun.start + MIN, night) > 0;
    if (!isNight) { const tg = napTarget(cfg(settings, 'nap', legacy), ageDays, napMs); add('nap', sleepRun.start + tg.ms, { source: tg.source, ms: tg.ms }); }
  } else if (lastSleep) {
    const c = cfg(settings, 'sleepWindow', legacy), r = wakeRange(ageDays);
    const from = c.mode === 'custom' ? lastSleep.end + c.minutes * MIN : r ? lastSleep.end + r.min : null;
    if (from) add('sleepWindow', from, { to: c.mode === 'custom' ? from : lastSleep.end + r.max });
  }
  const food = byNew.find((e) => (e.type === 'nursing' || e.type === 'bottle') && e.end != null);
  if (food && !byNew.some((e) => e.type === 'nursing' && e.end == null)) {
    const c = cfg(settings, 'feed', legacy), r = feedRef(ageDays);
    const gap = c.mode === 'custom' ? c.minutes * MIN : r ? r.max : null;
    if (gap) add('feed', food.start + gap, { since: food.start });
  }
  return out;
}
