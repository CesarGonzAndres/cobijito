// Gradual bedtime plan: move the usual bedtime a few minutes earlier (or later) every couple of days until the family's
// chosen hour. Pure functions, no DOM. It only schedules a gentle routine; it is not medical advice.
// plan = { from: 'YYYY-MM-DD' (start day), start: minutes (bedtime when it began), target: minutes, step: 5-30, every: 1-7 days }
const DAY = 86400000;
export const STEPS = [10, 15, 20, 30];
export const EVERY = [2, 3, 4];
export const DEFAULT_PLAN = { step: 15, every: 3 };
const ymd = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayNum = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / DAY; }; // calendar days, immune to DST
const wrap = (m) => ((m % 1440) + 1440) % 1440;
const okMin = (x) => Number.isInteger(x) && x >= 0 && x < 1440;

export function validPlan(p) {
  return !!p && typeof p.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.from) && okMin(p.start) && okMin(p.target)
    && STEPS.includes(p.step) && EVERY.includes(p.every) && p.start !== p.target;
}
// Where the plan stands on the day of `now`. Tonight's bedtime already includes the first step (day 0 = one step).
// Returns null when there is no valid plan. next = ms until the next change (null when done).
export function bedPlan(plan, now) {
  if (!validPlan(plan)) return null;
  const total = ((plan.target - plan.start + 720 + 1440) % 1440) - 720; // signed shortest distance, so 00:30 and 22:30 still work
  const dir = Math.sign(total), need = Math.ceil(Math.abs(total) / plan.step);
  const days = Math.max(0, dayNum(ymd(now)) - dayNum(plan.from));
  const steps = Math.min(need, Math.floor(days / plan.every) + 1);
  const done = steps >= need;
  const min = done ? plan.target : wrap(plan.start + dir * plan.step * steps);
  const daysLeft = done ? 0 : plan.every - (days % plan.every);
  return { min, done, steps, need, daysLeft, dir, target: plan.target, start: plan.start };
}
export const newPlan = (start, target, now, opts = {}) => ({ from: ymd(now), start, target, step: opts.step || DEFAULT_PLAN.step, every: opts.every || DEFAULT_PLAN.every });
