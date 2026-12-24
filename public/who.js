// Where a measure falls on the WHO growth curves (0-24 months). Pure functions, no DOM.
// z-score from LMS: z = ((v/M)^L - 1) / (L*S); percentile = normal CDF of z. This is a reference, never a diagnosis.
import { LMS } from './who-data.js';

export const KINDS = ['weight', 'length', 'head']; // kg, cm, cm
export const MAX_MONTHS = 24;
const MONTH = 30.4375;
export const Z_LINES = [[3, -1.8808], [15, -1.0364], [50, 0], [85, 1.0364], [97, 1.8808]]; // the curves drawn on the chart

const monthsOf = (ageDays) => ageDays / MONTH;
const table = (kind, sex) => LMS[`${kind}.${sex === 'boy' ? 'boy' : 'girl'}`];

// Linear interpolation between the two nearest completed months.
function lmsAt(kind, sex, ageDays) {
  const tb = table(kind, sex), m = monthsOf(ageDays);
  if (!tb || !(m >= 0) || m > MAX_MONTHS) return null;
  const i = Math.min(Math.floor(m), MAX_MONTHS - 1), f = m - i;
  return tb[i].map((v, k) => v + (tb[i + 1][k] - v) * f);
}

const erf = (x) => { // Abramowitz-Stegun 7.1.26, max error 1.5e-7
  const s = Math.sign(x); x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return s * y;
};
const cdf = (z) => 0.5 * (1 + erf(z / Math.SQRT2));

export function zscore(kind, sex, ageDays, v) {
  const p = lmsAt(kind, sex, ageDays);
  if (!p || !(v > 0)) return null;
  const [L, M, S] = p;
  return Math.abs(L) < 1e-9 ? Math.log(v / M) / S : (Math.pow(v / M, L) - 1) / (L * S);
}
// 1..99 (whole percent), or null when outside the 0-24 month range.
export function percentile(kind, sex, ageDays, v) {
  const z = zscore(kind, sex, ageDays, v);
  return z == null ? null : Math.min(99, Math.max(1, Math.round(cdf(z) * 100)));
}
// Value on the curve of a given z-score at this age.
export function valueAtZ(kind, sex, ageDays, z) {
  const p = lmsAt(kind, sex, ageDays);
  if (!p) return null;
  const [L, M, S] = p;
  return Math.abs(L) < 1e-9 ? M * Math.exp(S * z) : M * Math.pow(1 + L * S * z, 1 / L);
}
