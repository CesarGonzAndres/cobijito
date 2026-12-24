// The one-page pediatrician report (PDF): growth with WHO percentiles, the last 14 days, vaccines, medicines and temperatures.
// Built only from what the family logged. Never interprets it: no diagnosis, no "normal / abnormal".
import { createPage, textWidth } from './pdf.js';
import { periodStats, nightOf, dayStart, addDays } from './stats.js';
import { GROWTH, show, growthPoints, chartModel, ofKind, medSummary, vaccines, ageDaysAt, pctText } from './health.js';

const INK = '#1f2430', SOFT = '#6b7280', LINE = '#d6d9df', ACCENT = '#4b3fd6', GOLD = '#d98a00';
const fit = (s, w, size, bold) => { s = String(s ?? ''); if (textWidth(s, size, bold) <= w) return s; while (s.length > 1 && textWidth(s + '…', size, bold) > w) s = s.slice(0, -1); return s + '…'; };

// ctx: { t, lang, settings, records, events, now, imperial, vol, dur, num, ageLabel }
export function buildReport(ctx) {
  const { t, lang, settings, records, events, now, imperial } = ctx;
  const letter = lang === 'en';
  const W = letter ? 612 : 595, H = letter ? 792 : 842, M = 36, CW = W - 2 * M;
  const name = settings.babyName || t('appName');
  const page = createPage(W, H, { title: `${t('hReport')} - ${name}` });
  const day = (ts, year) => new Date(ts).toLocaleDateString(lang, { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
  const heading = (y, s, x = M, w = CW) => { page.text(x, y, s.toUpperCase(), { size: 8.5, bold: true, color: ACCENT }); page.line(x, y + 4, x + w, y + 4, { color: LINE }); return y + 18; };

  // ----- header -----
  page.text(M, M + 6, 'COBIJITO', { size: 8.5, bold: true, color: SOFT });
  page.text(W - M, M + 6, t('hReportMade', { d: day(now, true) }), { size: 8.5, color: SOFT, align: 'right' });
  page.text(M, M + 32, t('hReport'), { size: 21, bold: true, color: INK });
  const ageD = settings.birthDate ? ageDaysAt(settings.birthDate, now) : null;
  page.text(M, M + 52, fit(name, 220, 13, true), { size: 13, bold: true, color: INK });
  if (settings.birthDate) page.text(M + textWidth(fit(name, 220, 13, true), 13, true) + 8, M + 52, t('hRepAge', { a: ctx.ageLabel(Math.floor(ageD)), b: day(new Date(settings.birthDate + 'T00:00:00').getTime(), true) }), { size: 10, color: SOFT });
  let y = M + 80;

  // ----- growth -----
  y = heading(y, t('hGrowth'));
  const gap = 14, cw = (CW - 2 * gap) / 3, chH = 104;
  const label = { weight: t('hWeight'), length: t('hLength'), head: t('hHead') };
  const rows = [];
  GROWTH.forEach((kind, i) => {
    const x0 = M + i * (cw + gap);
    const pts = growthPoints(records, kind, settings.birthDate, settings.sex);
    const model = chartModel(kind, settings.sex, pts, ageD);
    page.text(x0, y + 2, label[kind], { size: 10, bold: true, color: INK });
    const last = pts[pts.length - 1];
    page.text(x0 + cw, y + 2, last ? `${show(kind, last.v, imperial)}${last.pct ? ' · P' + last.pct : ''}` : '–', { size: 9, color: SOFT, align: 'right' });
    const px = x0 + 22, py = y + 10, pw = cw - 26, ph = chH - 22;
    page.rect(px, py, pw, ph, { stroke: LINE });
    if (model) {
      const X = (m) => px + (m / model.xmax) * pw, Y = (v) => py + ph - ((v - model.ymin) / (model.ymax - model.ymin)) * ph;
      const disp = (v) => (imperial ? (kind === 'weight' ? v / 0.45359237 : v / 2.54) : v);
      for (let k = 0; k <= 3; k++) { const v = model.ymin + ((model.ymax - model.ymin) * k) / 3; page.text(px - 3, Y(v) + 2.5, String(Math.round(disp(v) * 10) / 10), { size: 6.5, color: SOFT, align: 'right' }); }
      const step = model.xmax <= 6 ? 1 : model.xmax <= 12 ? 2 : 4;
      for (let m = 0; m <= model.xmax; m += step) page.text(X(m), py + ph + 9, String(m), { size: 6.5, color: SOFT, align: 'center' });
      model.curves.forEach((c) => page.poly(c.pts.map(([m, v]) => [X(m), Y(v)]), { color: c.pct === 50 ? '#7a8294' : '#c3c8d2', width: c.pct === 50 ? 0.9 : 0.5 }));
      if (model.mine.length > 1) page.poly(model.mine.map(([m, v]) => [X(m), Y(v)]), { color: GOLD, width: 1 });
      model.mine.forEach(([m, v]) => page.dot(X(m), Y(v), 2.4, GOLD));
    } else page.text(px + pw / 2, py + ph / 2, settings.birthDate ? '–' : t('hNoBirth').split('.')[0], { size: 6.5, color: SOFT, align: 'center' });
    const prev = pts.length > 1 ? pts[pts.length - 2] : null;
    rows.push([label[kind], prev ? `${show(kind, prev.v, imperial)} (${day(prev.at, true)})` : '–', last ? `${show(kind, last.v, imperial)} (${day(last.at, true)})` : '–', last?.pct ? pctText(last.pct, t) : '–']);
  });
  y += chH + 10;
  const cols = [0, 150, 310, 440].map((c) => M + c);
  [t('hRepMeasure'), t('hRepFirst'), t('hRepLastValue'), t('hRepPct')].forEach((s, i) => page.text(cols[i], y, s, { size: 8, bold: true, color: SOFT }));
  y += 13;
  rows.forEach((r) => { r.forEach((s, i) => page.text(cols[i], y, fit(s, i === 0 ? 140 : 150, 9.5, i === 0), { size: 9.5, bold: i === 0, color: INK })); y += 13; });
  y += 10;

  // ----- last 14 days -----
  y = heading(y, t('hRepLast14'));
  const to = addDays(dayStart(now), 1), from = addDays(dayStart(now), -13);
  const st = periodStats(events, from, to, now, nightOf(settings));
  const kv = [];
  if (st) {
    kv.push([t('hRepSleep'), ctx.dur(st.sleep.perDayMs)], [t('hRepNightDay'), `${ctx.dur(st.sleep.nightPerDayMs)} · ${ctx.dur(st.sleep.dayPerDayMs)}`],
      [t('hRepNaps'), `${ctx.num(st.sleep.napsPerDay)}${st.sleep.avgNapMs ? ' · ' + ctx.dur(st.sleep.avgNapMs) : ''}`]);
    if (st.wake.count) kv.push([t('hRepWake'), ctx.dur(st.wake.avgMs)]);
    if (st.bottle.count) kv.push([t('hRepFormula'), `${ctx.num(st.bottle.perDayCount)} · ${ctx.vol(st.bottle.perDayMl)}`]);
    if (st.nursing.count) kv.push([t('hRepNursing'), `${ctx.num(st.nursing.perDayCount)} · ${ctx.dur(st.nursing.perDayMs)}`]);
    kv.push([t('hRepDiapers'), `${ctx.num(st.diaper.perDay)} (${t('pee')} ${ctx.num(st.diaper.peePerDay)} · ${t('poo')} ${ctx.num(st.diaper.pooPerDay)})`]);
  }
  if (!kv.length) { page.text(M, y, t('hRepNone'), { size: 9.5, color: SOFT }); y += 14; }
  else {
    const half = Math.ceil(kv.length / 2), colW = CW / 2 - 8;
    kv.forEach(([k, v], i) => {
      const cx = M + (i < half ? 0 : CW / 2 + 8), cy = y + (i % half) * 14;
      page.text(cx, cy, k, { size: 9.5, color: SOFT }); page.text(cx + colW, cy, fit(v, colW - 100, 9.5, true), { size: 9.5, bold: true, color: INK, align: 'right' });
    });
    y += half * 14;
  }
  y += 12;

  // ----- vaccines | medicines -----
  const hw = CW / 2 - 8, rx = M + CW / 2 + 8;
  const top = y;
  let ly = heading(top, t('hVaccines'), M, hw), ry = heading(top, t('hMeds'), rx, hw);
  const vac = vaccines(records, now);
  const maxRows = 7;
  if (!vac.given.length) { page.text(M, ly, t('hRepNone'), { size: 9.5, color: SOFT }); ly += 13; }
  vac.given.slice(0, maxRows).forEach((v) => { page.text(M, ly, day(v.at, true), { size: 9, color: SOFT }); page.text(M + 62, ly, fit(v.name, hw - 62, 9.5, true), { size: 9.5, bold: true, color: INK }); ly += 13; });
  if (vac.given.length > maxRows) { page.text(M, ly, t('hRepMore', { n: vac.given.length - maxRows }), { size: 8.5, color: SOFT }); ly += 13; }
  vac.pending.slice(0, 3).forEach((v, i) => { page.text(M, ly + 2, fit(t('hNextVac', { n: v.name, d: day(v.due, true) }), hw, 9, true), { size: 9, bold: true, color: ACCENT }); ly += i === 0 ? 14 : 12; });
  const since = now - 14 * 864e5, meds = medSummary(records, since);
  if (!meds.length) { page.text(rx, ry, t('hRepNone'), { size: 9.5, color: SOFT }); ry += 13; }
  meds.slice(0, maxRows).forEach((m) => {
    const n = ofKind(records, 'med').filter((r) => r.at >= since && (r.name || '').trim().toLowerCase() === (m.name || '').trim().toLowerCase()).length;
    page.text(rx, ry, fit(`${m.name}${m.last.dose ? ' · ' + m.last.dose : ''}`, hw - 90, 9.5, true), { size: 9.5, bold: true, color: INK });
    page.text(rx + hw, ry, `${n}× · ${day(m.last.at)}`, { size: 9, color: SOFT, align: 'right' }); ry += 13;
  });
  y = Math.max(ly, ry) + 10;

  // ----- temperatures -----
  const temps = ofKind(records, 'temp').filter((r) => r.at >= since);
  y = heading(y, t('hTemp'));
  if (!temps.length) { page.text(M, y, t('hRepNone'), { size: 9.5, color: SOFT }); y += 13; }
  else {
    const shown = temps.slice(0, 8), colW = CW / 4;
    shown.forEach((r, i) => {
      const cx = M + (i % 4) * colW, cy = y + Math.floor(i / 4) * 14;
      page.text(cx, cy, `${day(r.at)} ${new Date(r.at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })}`, { size: 8.5, color: SOFT });
      page.text(cx + colW - 12, cy, show('temp', r.v, imperial), { size: 9.5, bold: true, color: INK, align: 'right' });
    });
    y += Math.ceil(shown.length / 4) * 14;
    if (temps.length > shown.length) { page.text(M, y, t('hRepMore', { n: temps.length - shown.length }), { size: 8.5, color: SOFT }); y += 13; }
  }

  // ----- footer -----
  page.line(M, H - M - 24, W - M, H - M - 24, { color: LINE });
  const words = t('hRepDisclaimer').split(' '); let line = '', fy = H - M - 12;
  for (const w of words) { if (textWidth(line + ' ' + w, 8) > CW && line) { page.text(M, fy, line, { size: 8, color: SOFT }); fy += 10; line = w; } else line = line ? line + ' ' + w : w; }
  page.text(M, fy, line, { size: 8, color: SOFT });
  return page.bytes();
}
