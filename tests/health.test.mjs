// WHO percentiles, unit conversion, health helpers and the PDF writer.
import { percentile, zscore, valueAtZ } from '../public/who.js';
import { toMetric, fromMetric, show, inRange, medSummary, vaccines, hasFever, growthPoints, chartModel } from '../public/health.js';
import { createPage, textWidth } from '../public/pdf.js';
import { buildReport } from '../public/report.js';
import es from '../public/locales/es.js';
let bad = 0; const eq = (n, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log(ok ? 'ok  ' : 'FAIL', n, ok ? '' : `${JSON.stringify(a)} != ${JSON.stringify(b)}`); if (!ok) bad++; };
const near = (n, a, b, tol) => { const ok = Math.abs(a - b) <= tol; console.log(ok ? 'ok  ' : 'FAIL', n, ok ? '' : `${a} vs ${b}`); if (!ok) bad++; };

// WHO tables: published medians and SD lines (girl weight at birth: median 3.2322, -2SD 2.4, +2SD 4.2; boy length at 12 months: median 75.7)
eq('girl, 3.2322 kg at birth is the 50th percentile', percentile('weight', 'girl', 0, 3.2322), 50);
near('girl, 2.4 kg at birth is about -2 SD', zscore('weight', 'girl', 0, 2.4), -2, 0.06);
near('girl, 4.2 kg at birth is about +2 SD', zscore('weight', 'girl', 0, 4.2), 2, 0.06);
near('boy length at 12 months, median', valueAtZ('length', 'boy', 365.25, 0), 75.7, 0.1);
near('boy head at 6 months, median', valueAtZ('head', 'boy', 182.6, 0), 43.3, 0.15);
eq('interpolates between months (mid-month stays between neighbours)', (() => { const a = valueAtZ('weight', 'girl', 30.4375, 0), b = valueAtZ('weight', 'girl', 45.66, 0), c = valueAtZ('weight', 'girl', 60.875, 0); return a < b && b < c; })(), true);
eq('no percentile beyond 24 months', percentile('weight', 'girl', 800, 12), null);
eq('percentile is clamped to 1..99', [percentile('weight', 'boy', 0, 1.0), percentile('weight', 'boy', 0, 9)], [1, 99]);
eq('sex matters', percentile('weight', 'boy', 90, 6.4) < percentile('weight', 'girl', 90, 6.4), true);

// units
eq('lb input to kg', toMetric('weight', 10, true), 4.54);
eq('°F input to °C', toMetric('temp', 100.4, true), 38);
eq('inches to cm', toMetric('length', 20, true), 50.8);
eq('kg shown as lb', show('weight', 4.54, true), '10 lb');
eq('prefill converts back', fromMetric('temp', 38, true), '100.4');
eq('zero or empty is not a value', [toMetric('weight', 0, false), toMetric('weight', NaN, false)], [null, null]);
eq('range guard', [inRange('weight', 6), inRange('weight', 600), inRange('temp', 20), inRange('head', 41)], [true, false, false, true]);
eq('fever starts at 38', [hasFever(37.9), hasFever(38)], [false, true]);

// records
const D = 864e5, now = Date.UTC(2026, 11, 22, 17);
const recs = [
  { id: '1', kind: 'med', at: now - 3600e3, name: 'Paracetamol', dose: '2 ml' }, { id: '2', kind: 'med', at: now - 9 * 3600e3, name: 'paracetamol ' },
  { id: '3', kind: 'med', at: now - 20 * D, name: 'Vitamina D' },
  { id: '4', kind: 'vaccine', at: now - 60 * D, name: 'Hexavalente', due: now - 5 * D }, { id: '5', kind: 'vaccine', at: now - 2 * D, name: 'hexavalente', due: now + 50 * D },
  { id: '6', kind: 'vaccine', at: now - 10 * D, name: 'Rotavirus', due: now + 20 * D }, { id: '7', kind: 'vaccine', at: now - 200 * D, name: 'BCG', due: now - 150 * D },
];
const ms = medSummary(recs, now - 7 * D);
eq('medicines group by name ignoring case, newest first', ms.map((m) => [m.name, m.count]), [['Paracetamol', 2]]);
const v = vaccines(recs, now);
eq('a due date is done once the same vaccine is given later; very old ones drop', v.pending.map((r) => r.id), ['6', '5']);
eq('next vaccine is the earliest pending', v.next.name, 'Rotavirus');
const gp = growthPoints([{ id: 'a', kind: 'weight', at: Date.UTC(2026, 10, 12), v: 4.4 }, { id: 'b', kind: 'weight', at: Date.UTC(2026, 11, 10), v: 5.9 }], 'weight', '2026-09-12', 'girl');
eq('growth points come oldest first with percentiles', [gp[0].at < gp[1].at, gp.every((p) => p.pct >= 1 && p.pct <= 99)], [true, true]);
eq('no chart without a birth date', chartModel('weight', 'girl', gp, null), null);
eq('chart has 5 curves', chartModel('weight', 'girl', gp, 100).curves.length, 5);

// PDF writer
const page = createPage(595, 842, { title: 'Prueba ñ' }); page.text(40, 60, 'Niño (a) \\ b', { size: 12 }); page.line(0, 0, 10, 10); page.rect(1, 1, 5, 5, { fill: '#ff0000' }); page.dot(5, 5, 2);
const pdf = Buffer.from(page.bytes()).toString('latin1');
eq('pdf has header, trailer and one page', [pdf.startsWith('%PDF-1.4'), pdf.includes('/Count 1'), pdf.trimEnd().endsWith('%%EOF')], [true, true, true]);
const xref = +/startxref\n(\d+)/.exec(pdf)[1];
eq('xref offset points at the table', pdf.slice(xref, xref + 4), 'xref');
const offs = [...pdf.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map((m) => +m[1]);
eq('every object offset points at "N 0 obj"', offs.every((o, i) => pdf.slice(o).startsWith(`${i + 1} 0 obj`)), true);
eq('stream length matches', (() => { const m = /\/Length (\d+) >>\nstream\n([\s\S]*)\nendstream/.exec(pdf); return +m[1] === m[2].length; })(), true);
eq('parentheses and backslashes are escaped', pdf.includes('(Ni\\361o \\(a\\) \\\\ b)'), true);
eq('text width grows with size', textWidth('Hola', 20) > textWidth('Hola', 10), true);

// the report builds on every language
const t = (k, vars = {}) => { let s = es[k] ?? k; for (const x in vars) s = s.replace(`{${x}}`, vars[x]); return s; };
for (const lang of ['es', 'en', 'pt-BR']) {
  const bytes = buildReport({ t, lang, settings: { babyName: 'Maite', birthDate: '2026-09-12', sex: 'girl' }, records: recs.concat([{ id: 'w', kind: 'weight', at: now - 5 * D, v: 5.9 }]), events: [{ id: 's', type: 'sleep', start: now - 20 * 3600e3, end: now - 10 * 3600e3 }], now, imperial: false, vol: (m) => m + ' ml', dur: (m) => m + ' ms', num: String, ageLabel: () => '3 m' });
  eq(`report builds (${lang})`, [bytes.length > 2000, Buffer.from(bytes).toString('latin1').includes('%%EOF')], [true, true]);
}
const empty = buildReport({ t, lang: 'es', settings: {}, records: [], events: [], now, imperial: false, vol: String, dur: String, num: String, ageLabel: () => '' });
eq('report builds with no data and no birth date', empty.length > 1000, true);
console.log(bad ? `FAIL (${bad})` : 'ok: health');
process.exit(bad ? 1 : 0);
