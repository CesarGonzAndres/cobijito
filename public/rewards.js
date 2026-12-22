// Puntadas: coins, streak and shop. Pure functions (no DOM, no network) so they are easy to test.
// Coins reward steady care, not volume: a day earns at most DAY_CAP no matter how many entries are logged.
// State is monotonic (days, bonus and owned only grow), so two parents writing at once merge without double counting.
export const DAY_CAP = 20, MAX_ENTRIES = 8, MIN_GAP = 2 * 60000, REST_PER_WEEK = 2, WEEK_GOAL_DAYS = 5, WEEK_BONUS = 20;
export const MILESTONES = [[7, 15], [30, 60], [100, 150]];
const CARE = ['sleep', 'nursing', 'bottle', 'pump', 'diaper'];
const FOOD = ['nursing', 'bottle', 'pump'];

// Shop. `file` ones are ready; the rest show as "soon". Prices are in Puntadas.
export const CATALOG = [
  { id: 'primeros-sabores', price: 300, file: 'resources/primeros-sabores-6-8m.pdf', icon: '🥄' },
  { id: 'alergenos', price: 150, icon: '🥜' },
  { id: 'atragantamiento', price: 100, icon: '🚨' },
  { id: 'sueno-por-edad', price: 300, icon: '🌙' },
  { id: 'recetas-hierro', price: 300, icon: '🥕' },
  { id: 'juegos-por-etapa', price: 150, icon: '🧸' },
];

export const dayKey = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const keyToDate = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (k, n) => { const d = keyToDate(k); d.setDate(d.getDate() + n); return dayKey(d.getTime()); };
export const weekStart = (k) => { const d = keyToDate(k); return addDays(k, -((d.getDay() + 6) % 7)); }; // Monday

// Points for one day from that day's events. Returns {pts, parts}.
export function scoreDay(evs) {
  const kept = []; let last = -Infinity;
  for (const e of [...evs].filter((x) => CARE.includes(x.type)).sort((a, b) => a.start - b.start)) {
    if (e.start - last < MIN_GAP) continue; // double taps and duplicates earn nothing
    kept.push(e); last = e.start;
  }
  if (!kept.length) return { pts: 0, parts: { first: 0, entries: 0, variety: 0, together: 0 } };
  const types = new Set(kept.map((e) => (FOOD.includes(e.type) ? 'food' : e.type)));
  const by = new Set(kept.map((e) => e.by).filter(Boolean));
  const parts = { first: 5, entries: Math.min(kept.length, MAX_ENTRIES), variety: types.has('sleep') && types.has('food') && types.has('diaper') ? 4 : 0, together: by.size >= 2 ? 3 : 0 };
  return { pts: Math.min(DAY_CAP, parts.first + parts.entries + parts.variety + parts.together), parts };
}

export const emptyState = () => ({ days: {}, bonus: {}, owned: [], paidSpent: {} });

// Bank every finished day inside the events we have loaded (never today: it can still change).
// Returns {patch, state}; patch holds only what grew, ready to merge into storage.
export function settle(state, events, now = Date.now()) {
  const today = dayKey(now), byDay = {};
  for (const e of events) (byDay[dayKey(e.start)] ||= []).push(e);
  const patch = { days: {}, bonus: {}, owned: [] };
  const days = { ...state.days };
  for (const [k, evs] of Object.entries(byDay)) {
    if (k >= today) continue;
    const { pts } = scoreDay(evs);
    if (pts > (days[k] || 0)) { days[k] = pts; patch.days[k] = pts; }
  }
  const bonus = { ...state.bonus };
  const grant = (id, n) => { if (!(id in bonus)) { bonus[id] = n; patch.bonus[id] = n; } };
  // Weeks (Monday to Sunday) that are over: 5 or more active days earns the weekly bonus.
  const weeks = new Set(Object.keys(days).filter((k) => days[k] > 0).map(weekStart));
  for (const w of weeks) if (addDays(w, 6) < today) {
    let n = 0; for (let i = 0; i < 7; i++) if (days[addDays(w, i)] > 0) n++;
    if (n >= WEEK_GOAL_DAYS) grant('w:' + w, WEEK_BONUS);
  }
  const next = { ...state, days, bonus };
  const s = streakOf(next, now);
  for (const [len, coins] of MILESTONES) if (s.best >= len) grant('m:' + len, coins);
  return { patch, state: { ...next, bonus } };
}

// Streak in days. A day counts if either parent logged. Up to REST_PER_WEEK empty days per week are forgiven.
// `todayActive` lets today count while it is still running, without ever breaking the streak if it is empty so far.
export function streakOf(state, now = Date.now(), todayActive = false) {
  const today = dayKey(now), active = (k) => (state.days[k] || 0) > 0 || (k === today && todayActive);
  const keys = Object.keys(state.days).filter((k) => state.days[k] > 0).sort();
  if (!keys.length && !todayActive) return { current: 0, best: 0, rest: {} };
  const first = keys[0] && keys[0] < today ? keys[0] : today;
  const rest = {}; let cur = 0, best = 0, run = 0, k = first;
  // Walk forward from the first active day; rest days are spent in the week they fall in.
  for (; k <= today; k = addDays(k, 1)) {
    if (active(k)) { run++; best = Math.max(best, run); continue; }
    if (k === today) continue; // today is not over
    const w = weekStart(k); rest[w] = (rest[w] || 0) + 1;
    if (rest[w] > REST_PER_WEEK) run = 0;
  }
  cur = run;
  return { current: cur, best, rest };
}

const priceSum = (state) => state.owned.reduce((a, id) => a + (CATALOG.find((c) => c.id === id)?.price || 0), 0);
// What was paid from bought coins is recorded by the server in paidSpent; the rest of each price came out of earned coins.
export const paidSpent = (state) => Object.values(state.paidSpent || {}).reduce((a, b) => a + b, 0);
export const spent = (state) => priceSum(state) - paidSpent(state);
export const earned = (state) => Object.values(state.days).reduce((a, b) => a + b, 0) + Object.values(state.bonus).reduce((a, b) => a + b, 0);
export const earnedBalance = (state) => earned(state) - spent(state);
// Bought coins (paid) live on the server wallet and never count for the streak, the duel or any league.
export const balance = (state, paid = 0) => earnedBalance(state) + paid;

export function canBuy(state, id, paid = 0) {
  const item = CATALOG.find((c) => c.id === id);
  if (!item || !item.file) return 'soon';
  if (state.owned.includes(id)) return 'owned';
  return balance(state, paid) >= item.price ? 'ok' : 'poor';
}

// Papá vs. mamá: each person's Puntadas for a week (Monday to Sunday), from their own entries. Friendly, family-only.
export function weeklyDuel(events, now = Date.now()) {
  const today = dayKey(now), wk = weekStart(today), last = addDays(wk, -7);
  const people = [...new Set(events.map((e) => e.by).filter(Boolean))];
  const total = (start) => Object.fromEntries(people.map((who) => {
    let n = 0;
    for (let i = 0; i < 7; i++) { const k = addDays(start, i); if (k > today) break; n += scoreDay(events.filter((e) => e.by === who && dayKey(e.start) === k)).pts; }
    return [who, n];
  }));
  return { people, thisWeek: total(wk), lastWeek: total(last) };
}
