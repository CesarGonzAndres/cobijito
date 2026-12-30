// Night shifts of the two parents. Pure functions, no DOM.
// doc = { on, from: 'HH:MM', slots: [role x 4], last?: { at, by, to } | null }; role = 'mama' | 'papa'.
// The night is four stretches of two hours starting at `from`. Whoever covers the stretch has the shift, until someone hands it over
// or takes it by hand (`last`). A hand-over holds until the plan itself changes hands again, so nobody has to undo anything.
const HOUR = 3600000, DAY = 86400000, SKEW = 120000; // two phones never agree to the second
export const SLOTS = 4, SLOT_MS = 2 * HOUR;
export const ROLES = ['mama', 'papa'];
export const DEFAULT_SHIFTS = { on: true, from: '22:00', slots: ['mama', 'mama', 'papa', 'papa'] };
export const otherRole = (r) => (r === 'mama' ? 'papa' : 'mama');

export function validShifts(d) {
  return !!d && d.on === true && /^([01]\d|2[0-3]):[0-5]\d$/.test(d.from || '') && Array.isArray(d.slots) && d.slots.length === SLOTS && d.slots.every((r) => ROLES.includes(r));
}
const startOn = (d, dayTs) => { const [h, m] = d.from.split(':').map(Number), x = new Date(dayTs); x.setHours(h, m, 0, 0); return x.getTime(); };
// The night `now` is in: { start, end }, or null outside the hours that are split.
export function nightAt(d, now) {
  for (const day of [now - DAY, now]) { const start = startOn(d, day), end = start + SLOTS * SLOT_MS; if (now >= start && now < end) return { start, end }; }
  return null;
}
// Runs of consecutive stretches covered by the same person: [{ role, from, to }].
export function runs(d, start) {
  const out = [];
  d.slots.forEach((role, i) => { const from = start + i * SLOT_MS, last = out[out.length - 1]; if (last && last.role === role) last.to = from + SLOT_MS; else out.push({ role, from, to: from + SLOT_MS }); });
  return out;
}
// Who has the shift at `now`, since when and until when. `first` = nobody handed anything over yet tonight; `by` = who did it by hand.
export function shiftAt(d, now) {
  if (!validShifts(d)) return null;
  const night = nightAt(d, now); if (!night) return null;
  const all = runs(d, night.start), i = all.findIndex((r) => now >= r.from && now < r.to), run = all[i], h = d.last;
  const manual = h && ROLES.includes(h.to) && h.at >= run.from && h.at <= now + SKEW ? h : null;
  const role = manual ? manual.to : run.role;
  const next = all.slice(i + 1).find((r) => r.role !== role); // when the plan passes it to the other one
  return { role, since: manual ? manual.at : run.from, until: next ? next.from : night.end, first: !manual && i === 0, by: manual ? manual.by : null };
}
// Next time the plan gives the shift to `role` while the other one has it: that is when their phone should ring. Null if it never does.
export function nextTurn(d, now, role) {
  if (!validShifts(d)) return null;
  const night = nightAt(d, now) || { start: [now, now + DAY].map((x) => startOn(d, x)).find((x) => x > now) };
  for (const r of runs(d, night.start)) {
    if (r.role !== role || r.from <= now || r.from === night.start) continue; // the first run belongs to whoever is still up
    if (shiftAt(d, r.from - 1)?.role !== role) return r.from;
  }
  return null;
}
// Hours each one can sleep, and in how many pieces.
export function rest(d) {
  const out = {};
  for (const role of ROLES) { const r = runs(d, 0).filter((x) => x.role !== role); out[role] = { hours: r.reduce((a, x) => a + (x.to - x.from) / HOUR, 0), pieces: r.length }; }
  return out;
}

// What the one who wakes up needs to know: last feed, last diaper and whether the baby sleeps. Events newest first.
export function relay(events) {
  const feed = events.find((e) => e.type === 'nursing' || e.type === 'bottle') || null;
  const diaper = events.find((e) => e.type === 'diaper') || null;
  const sleep = events.find((e) => e.type === 'sleep') || null;
  let state = null;
  if (sleep) {
    const wk = sleep.end == null ? events.filter((e) => e.type === 'waking' && e.start >= sleep.start) : [];
    const open = wk.find((w) => w.end == null);
    if (open) state = { asleep: false, since: open.start };
    else if (sleep.end == null) state = { asleep: true, since: wk.reduce((m, w) => Math.max(m, w.end), sleep.start) };
    else state = { asleep: false, since: sleep.end };
  }
  return { feed, diaper, state };
}
