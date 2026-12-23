// "Su patrón": what is typical for THIS baby, from her own log. Pure functions, no DOM.
// Uses the median of the last 14 days so one odd day (party, noise, illness) does not move the result.
// Not a diagnosis: it only describes what was logged.
const MIN = 60000, HOUR = 60 * MIN;
export const WINDOW_DAYS = 14;
export const MIN_CYCLES = 10; // wake windows needed before showing anything
export const MIN_NAPS = 5; // finished daytime naps needed before the nap timer uses her own typical length
const dayStart = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
const addDays = (ts, n) => { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); };
const minOfDay = (ts) => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); };

export function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
// Weighted quantile of [{v, w}] (w = how much the value counts). Recent days get a bigger weight so the result follows her as she grows.
export function wQuantile(items, q) {
  if (!items.length) return null;
  const s = [...items].sort((a, b) => a.v - b.v), tot = s.reduce((t, x) => t + x.w, 0);
  let acc = 0;
  for (const x of s) { acc += x.w; if (acc >= tot * q - 1e-9) return x.v; }
  return s[s.length - 1].v;
}
export const RECENT_HALF_LIFE_DAYS = 7; // a day a week ago counts half as much as today
export const MIN_NAP_SAMPLES = 4; // samples needed before the 1st / 2nd / 3rd nap get their own numbers
export const MAX_NAP_SLOTS = 5;
// Median clock time (minutes since midnight). Times before `cut` count as after midnight so 23:30 and 00:30 average well.
const clockMedian = (mins, cut = 0) => { const m = median(mins.map((x) => (x < cut ? x + 1440 : x))); return m == null ? null : Math.round(m) % 1440; };

// How naps usually go (cuna/brazos/coche/paseo, field `how`). A nap that differs from her usual way is "out of the ordinary" (e.g. the one
// nap in the stroller): it and the awake windows around it are left out of the pattern so one odd nap does not move it.
// Needs 3+ naps with `how` and one way covering at least half of them; before that nothing is excluded.
export const HOWS = ['crib', 'arms', 'stroller', 'walk'];
export function usualHow(sleeps) {
  const c = {}; let n = 0;
  for (const s of sleeps) if (HOWS.includes(s.how)) { c[s.how] = (c[s.how] || 0) + 1; n++; }
  const top = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
  return n >= 3 && top[1] * 2 >= n ? top[0] : null;
}

// events: store events. night: { from, to } in minutes. Returns null-valued fields while data is missing.
export function pattern(events, now, night = { from: 19 * 60, to: 7 * 60 }) {
  const from = addDays(dayStart(now), -WINDOW_DAYS), today = dayStart(now);
  const sleeps = events.filter((e) => e.type === 'sleep' && e.end != null).sort((a, b) => a.start - b.start);
  const isNight = (s) => { const m = minOfDay(s.start); return night.from > night.to ? m >= night.from || m < night.to : m >= night.from && m < night.to; };

  // Awake time between sleeps that ends in a daytime nap ("between naps").
  const usual = usualHow(sleeps.filter((s) => s.start >= from && !isNight(s)));
  const odd = (s) => usual != null && HOWS.includes(s.how) && s.how !== usual;
  const wakes = [];
  for (let i = 0; i + 1 < sleeps.length; i++) {
    const w = sleeps[i + 1].start - sleeps[i].end;
    if (sleeps[i].end >= from && w > 0 && w < 10 * HOUR && !isNight(sleeps[i + 1]) && !odd(sleeps[i + 1]) && !(odd(sleeps[i]) && !isNight(sleeps[i]))) wakes.push(w);
  }
  const recent = sleeps.filter((s) => s.start >= from);
  const naps = recent.filter((s) => !isNight(s) && !odd(s));
  const nights = recent.filter(isNight);
  // First nap of each day, and bedtime = start of night sleep (clock time, shifted past midnight when the night window crosses it).
  const firstNaps = [];
  const seen = new Set();
  for (const n of naps) { const d = dayStart(n.start); if (!seen.has(d)) { seen.add(d); firstNaps.push(minOfDay(n.start)); } }
  const bed = nights.filter((s) => minOfDay(s.start) >= night.from || night.from > night.to).map((s) => minOfDay(s.start));

  // Per complete day (today is still running, so it is left out).
  const dayKeys = [...Array(WINDOW_DAYS)].map((_, i) => addDays(today, -WINDOW_DAYS + i));
  const inDay = (e, d) => e.start >= d && e.start < addDays(d, 1);
  const bottles = events.filter((e) => e.type === 'bottle' && e.start >= from && e.start < today);
  const diapers = events.filter((e) => e.type === 'diaper' && e.start >= from && e.start < today);
  const first = events.reduce((m, e) => Math.min(m, e.start), Infinity);
  const days = dayKeys.filter((d) => d >= dayStart(first)); // days since she was first logged
  const bottleDays = days.map((d) => bottles.filter((b) => inDay(b, d)));
  const withBottle = bottleDays.filter((x) => x.length);
  const diaperDays = days.map((d) => diapers.filter((x) => inDay(x, d)).length);
  const firstFeeds = withBottle.map((x) => minOfDay(x.sort((a, b) => a.start - b.start)[0].start));

  // Gap between feeds (start to start) while she is awake in daytime: night feeds are spaced differently and would skew it.
  const feeds = events.filter((e) => (e.type === 'nursing' || e.type === 'bottle') && e.start >= from - 2 * HOUR).sort((a, b) => a.start - b.start);
  const feedGaps = [];
  for (let i = 0; i + 1 < feeds.length; i++) {
    const g = feeds[i + 1].start - feeds[i].start;
    if (feeds[i + 1].start >= from && g >= 20 * MIN && g < 8 * HOUR && !isNight(feeds[i + 1])) feedGaps.push(g);
  }

  // Each nap of the day on its own (the 1st is not like the last): awake time before it and how long it lasts, weighted toward recent days.
  const byNapRaw = [];
  for (let i = 0; i < sleeps.length; i++) {
    const s = sleeps[i];
    if (s.start < from || isNight(s) || odd(s)) continue; // an out-of-the-ordinary nap does not teach the pattern
    const idx = Math.min(recent.filter((x) => !isNight(x)).filter((x) => dayStart(x.start) === dayStart(s.start) && x.start <= s.start).length, MAX_NAP_SLOTS) - 1;
    const w = Math.pow(0.5, (today - dayStart(s.start)) / (RECENT_HALF_LIFE_DAYS * 24 * HOUR));
    const prev = sleeps[i - 1], wake = prev && prev.end != null && !(odd(prev) && !isNight(prev)) ? s.start - prev.end : null;
    (byNapRaw[idx] ||= { wake: [], nap: [] });
    if (wake != null && wake > 0 && wake < 10 * HOUR) byNapRaw[idx].wake.push({ v: wake, w });
    byNapRaw[idx].nap.push({ v: s.end - s.start, w });
  }
  const byNap = [...Array(MAX_NAP_SLOTS)].map((_, i) => {
    const r = byNapRaw[i];
    if (!r || r.wake.length < MIN_NAP_SAMPLES || r.nap.length < MIN_NAP_SAMPLES) return null;
    return {
      n: i + 1, samples: Math.min(r.wake.length, r.nap.length),
      wakeMs: wQuantile(r.wake, 0.5), wakeLo: wQuantile(r.wake, 0.25), wakeHi: wQuantile(r.wake, 0.75),
      napMs: wQuantile(r.nap, 0.5), napLo: wQuantile(r.nap, 0.25), napHi: wQuantile(r.nap, 0.75),
    };
  });

  const ready = wakes.length >= MIN_CYCLES;
  return {
    byNap, // per nap of the day (index 0 = 1st nap); null where there are too few samples
    usualHow: usual, cycles: wakes.length, needed: MIN_CYCLES, ready,
    wakeMs: ready ? median(wakes) : null,
    feedMs: feedGaps.length >= MIN_CYCLES ? median(feedGaps) : null, // typical time between daytime feeds
    napMs: naps.length >= MIN_NAPS ? median(naps.map((n) => n.end - n.start)) : null, // typical nap length; needs fewer samples than the rest
    napMin: ready && firstNaps.length >= 3 ? clockMedian(firstNaps) : null,
    bedMin: ready && bed.length >= 3 ? clockMedian(bed, 12 * 60) : null,
    bottles: bottles.length >= MIN_CYCLES && withBottle.length >= 3
      ? { ml: median(bottles.filter((b) => b.ml).map((b) => b.ml)), perDay: median(withBottle.map((x) => x.length)), firstMin: clockMedian(firstFeeds) } : null,
    diapers: diapers.length >= MIN_CYCLES && days.length >= 3 ? { perDay: median(diaperDays) } : null,
  };
}
