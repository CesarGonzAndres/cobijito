// Gradual bedtime plan: move the usual bedtime a few minutes earlier (or later) every couple of days until the family's
// chosen hour. Pure functions, no DOM. It only schedules a gentle routine; it is not medical advice.
// plan = { from: 'YYYY-MM-DD' (start day), start: minutes (bedtime when it began), target: minutes, step: 10-30, every: 2-4 days,
//          wStart?, wTarget?: optional morning wake-up, moved with the same step and rhythm }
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
    && STEPS.includes(p.step) && EVERY.includes(p.every) && p.start !== p.target
    && (p.wStart == null && p.wTarget == null || (okMin(p.wStart) && okMin(p.wTarget) && p.wStart !== p.wTarget));
}
// One clock time walking from `start` to `target` in `n` steps (shortest way round midnight, never past the target).
const walk = (start, target, step, n) => {
  const total = ((target - start + 720 + 1440) % 1440) - 720, need = Math.ceil(Math.abs(total) / step);
  return { min: n >= need ? target : wrap(start + Math.sign(total) * step * n), need, dir: Math.sign(total) };
};
// Where the plan stands on the day of `now`. Tonight's bedtime already includes the first step (day 0 = one step).
// Returns null when there is no valid plan. next = ms until the next change (null when done).
export function bedPlan(plan, now) {
  if (!validPlan(plan)) return null;
  const days = Math.max(0, dayNum(ymd(now)) - dayNum(plan.from));
  const n = Math.floor(days / plan.every) + 1; // steps taken by today
  const bed = walk(plan.start, plan.target, plan.step, n); // signed shortest distance, so 00:30 and 22:30 still work
  const wake = plan.wStart != null ? walk(plan.wStart, plan.wTarget, plan.step, n) : null;
  const need = Math.max(bed.need, wake ? wake.need : 0), steps = Math.min(need, n);
  const done = steps >= need;
  const daysLeft = done ? 0 : plan.every - (days % plan.every);
  return { min: bed.min, done, steps, need, daysLeft, dir: bed.dir, target: plan.target, start: plan.start,
    bedDone: n >= bed.need, wake: wake && { min: wake.min, target: plan.wTarget, done: n >= wake.need, dir: wake.dir } };
}
export const newPlan = (start, target, now, opts = {}) => ({ from: ymd(now), start, target, step: opts.step || DEFAULT_PLAN.step, every: opts.every || DEFAULT_PLAN.every,
  ...(opts.wStart != null && opts.wTarget != null ? { wStart: opts.wStart, wTarget: opts.wTarget } : {}) });
