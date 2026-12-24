// Health log logic (growth, vaccines, temperature, medicines). Pure functions, no DOM.
// A record: { id, kind: 'weight'|'length'|'head'|'temp'|'vaccine'|'med', at: ms, v?: number (kg, cm or °C), name?, dose?, note?, due?: ms, by? }
// Values are always stored in metric; the screens convert for people who use ounces/pounds.
import { percentile, valueAtZ, Z_LINES, MAX_MONTHS } from './who.js';

export const GROWTH = ['weight', 'length', 'head'];
export const FEVER_C = 38; // from here on the app shows a gentle "talk to your pediatrician" note; it never diagnoses

const LB = 0.45359237, IN = 2.54;
// Display helpers: imperial = pounds, inches and °F.
export function show(kind, v, imperial) {
  if (v == null) return '–';
  const r = (x, d) => (Math.round(x * 10 ** d) / 10 ** d);
  if (kind === 'weight') return imperial ? `${r(v / LB, 1)} lb` : `${r(v, 2)} kg`;
  if (kind === 'temp') return imperial ? `${r(v * 1.8 + 32, 1)} °F` : `${r(v, 1)} °C`;
  return imperial ? `${r(v / IN, 1)} in` : `${r(v, 1)} cm`;
}
export const unitLabel = (kind, imperial) => (kind === 'weight' ? (imperial ? 'lb' : 'kg') : kind === 'temp' ? (imperial ? '°F' : '°C') : imperial ? 'in' : 'cm');
// What a person typed (in their units) -> stored metric value.
export function toMetric(kind, x, imperial) {
  if (!(x > 0)) return null;
  const v = !imperial ? x : kind === 'weight' ? x * LB : kind === 'temp' ? (x - 32) / 1.8 : x * IN;
  return Math.round(v * 100) / 100;
}
// Stored metric value -> the number to pre-fill in an input.
export function fromMetric(kind, v, imperial) {
  if (v == null) return '';
  const x = !imperial ? v : kind === 'weight' ? v / LB : kind === 'temp' ? v * 1.8 + 32 : v / IN;
  return String(Math.round(x * 100) / 100);
}
// Sensible input limits (metric), also enforced by the Firestore rules (0 < v <= 300).
export const LIMITS = { weight: [0.5, 40], length: [30, 130], head: [25, 60], temp: [34, 43] };
export const inRange = (kind, v) => v != null && v >= LIMITS[kind][0] && v <= LIMITS[kind][1];

export const ageDaysAt = (birthDate, ts) => (birthDate ? Math.max(0, (ts - new Date(birthDate + 'T00:00:00').getTime()) / 864e5) : null);

export const ofKind = (records, kind) => records.filter((r) => r.kind === kind).sort((a, b) => b.at - a.at); // newest first
export const latest = (records, kind) => ofKind(records, kind)[0] || null;

// Growth points oldest first, with the WHO percentile of each when the birth date and sex are known and the baby is under 24 months.
export function growthPoints(records, kind, birthDate, sex) {
  return ofKind(records, kind).reverse().map((r) => {
    const age = ageDaysAt(birthDate, r.at);
    return { id: r.id, at: r.at, v: r.v, age, pct: age == null ? null : percentile(kind, sex, age, r.v) };
  });
}

// "pct" in words for the screen, e.g. "percentil 47". Never says good or bad.
export const pctText = (p, t) => (p == null ? '' : t('hPct', { p }));

// Medicines grouped by name (case-insensitive), most recently given first: { name, last: record, count }.
export function medSummary(records, sinceMs = 0) {
  const by = new Map();
  for (const r of ofKind(records, 'med')) {
    if (r.at < sinceMs) continue;
    const k = (r.name || '').trim().toLowerCase();
    if (!by.has(k)) by.set(k, { name: r.name, last: r, count: 0 });
    by.get(k).count++;
  }
  return [...by.values()];
}
export const hasFever = (c) => c != null && c >= FEVER_C;

// Vaccines: given ones (newest first) and the pending "next dose" dates. A due date stays pending until a later record with the same name is logged;
// one that is more than 60 days late is dropped (the family probably took care of it outside the app).
export function vaccines(records, now) {
  const given = ofKind(records, 'vaccine');
  const key = (r) => (r.name || '').trim().toLowerCase();
  const pending = given.filter((r) => r.due && r.due >= now - 60 * 864e5 && !given.some((o) => key(o) === key(r) && o.at > r.at)).sort((a, b) => a.due - b.due);
  return { given, pending, next: pending[0] || null };
}

// Everything a growth chart needs, shared by the screen (SVG) and the PDF: the reference curves over the visible months and the baby's points.
// x is age in months, y the value in metric. Returns null when there is no birth date.
export function chartModel(kind, sex, points, ageNowDays) {
  if (ageNowDays == null) return null;
  const MONTH = 30.4375;
  const lastAge = Math.max(ageNowDays, ...points.map((p) => p.age ?? 0)) / MONTH;
  const xmax = Math.min(MAX_MONTHS, Math.max(3, Math.ceil(lastAge + 1)));
  const steps = Math.max(12, xmax * 2);
  const curves = Z_LINES.map(([pct, z]) => ({ pct, pts: Array.from({ length: steps + 1 }, (_, i) => { const m = (xmax * i) / steps; return [m, valueAtZ(kind, sex, m * MONTH, z)]; }) }));
  const mine = points.filter((p) => p.age != null && p.age / MONTH <= MAX_MONTHS).map((p) => [p.age / MONTH, p.v]);
  const all = [...curves[0].pts, ...curves[4].pts, ...mine].map((q) => q[1]);
  const lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo) * 0.06;
  return { xmax, ymin: lo - pad, ymax: hi + pad, curves, mine };
}
