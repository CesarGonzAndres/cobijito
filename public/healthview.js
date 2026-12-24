// The Salud tab: growth with WHO percentiles, vaccines, temperature, medicines, and the pediatrician report (PDF).
// app.js hands in what it owns (sheets, undo toasts, settings, events) through `ctx`, so this file only deals with health.
import { GROWTH, FEVER_C, show, unitLabel, toMetric, fromMetric, inRange, LIMITS, ofKind, growthPoints, chartModel, vaccines, hasFever, pctText, ageDaysAt } from './health.js';
import { buildReport } from './report.js';
import * as native from './native.js';

const HOUR = 36e5, DAY = 864e5;
const ICON = { weight: '⚖️', length: '📏', head: '🧢', temp: '🌡️', vaccine: '💉', med: '💊' };

export function createHealth(ctx) {
  const { $, t, esc } = ctx;
  let records = [], kind = 'weight', allVac = false;

  const imperial = () => ctx.imperial();
  const settings = () => ctx.settings();
  const dayFmt = (ts, year) => new Date(ts).toLocaleDateString(ctx.lang(), { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
  const timeFmt = (ts) => new Date(ts).toLocaleTimeString(ctx.lang(), { hour: '2-digit', minute: '2-digit' });
  const stamp = (ts) => `${dayFmt(ts)} · ${timeFmt(ts)}`;
  const localInput = (ts) => { const d = new Date(ts); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  const fromInput = (v) => (v ? new Date(v).getTime() : null);
  const dateInput = (ts) => localInput(ts).slice(0, 10);
  const fromDate = (v) => (v ? new Date(v + 'T12:00:00').getTime() : null); // noon: a date never slips a day with the time zone
  const kindName = (k) => t(k === 'weight' ? 'hWeight' : k === 'length' ? 'hLength' : k === 'head' ? 'hHead' : k === 'temp' ? 'hTemp' : k === 'vaccine' ? 'hVaccines' : 'hMeds');

  // ----- data -----
  const store = () => ctx.store();
  const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));
  const addU = async (r) => { const id = await store().addHealth(clean(r)); return () => store().removeHealth(id); };
  const updU = async (r, patch) => {
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, r[k] ?? (k === 'due' ? null : '')])); // strings are cleared with '' (the rules accept null only for `due`)
    await store().updateHealth(r.id, patch); return () => store().updateHealth(r.id, before);
  };
  const delU = async (r) => { const { id, ...rest } = r; await store().removeHealth(id); return () => store().addHealth(rest); };

  // ----- growth chart (SVG) -----
  function chartSvg(k, pts, ageNow) {
    const m = chartModel(k, settings().sex, pts, ageNow);
    if (!m) return '';
    const Wd = 320, Ht = 190, L = 36, R = 10, T = 10, B = 24, pw = Wd - L - R, ph = Ht - T - B;
    const X = (v) => (L + (v / m.xmax) * pw).toFixed(1), Y = (v) => (T + ph - ((v - m.ymin) / (m.ymax - m.ymin)) * ph).toFixed(1);
    const disp = (v) => Math.round(fromMetric(k, v, imperial()) * 10) / 10;
    const grid = [0, 1, 2, 3].map((i) => { const v = m.ymin + ((m.ymax - m.ymin) * i) / 3; return `<line x1="${L}" x2="${Wd - R}" y1="${Y(v)}" y2="${Y(v)}" class="g"/><text x="${L - 5}" y="${+Y(v) + 3}" text-anchor="end">${disp(v)}</text>`; }).join('');
    const step = m.xmax <= 6 ? 1 : m.xmax <= 12 ? 2 : 4;
    let xs = ''; for (let i = 0; i <= m.xmax; i += step) xs += `<text x="${X(i)}" y="${Ht - 8}" text-anchor="middle">${i}</text>`;
    const curves = m.curves.map((c) => `<polyline class="c${c.pct === 50 ? ' mid' : ''}" points="${c.pts.map(([a, v]) => X(a) + ',' + Y(v)).join(' ')}"/>`).join('');
    const labels = m.curves.map((c) => `<text class="pl" x="${Wd - R + 1}" y="${+Y(c.pts[c.pts.length - 1][1]) + 3}">${c.pct}</text>`).join('');
    const me = m.mine.length > 1 ? `<polyline class="me" points="${m.mine.map(([a, v]) => X(a) + ',' + Y(v)).join(' ')}"/>` : '';
    const dots = m.mine.map(([a, v]) => `<circle class="dot" cx="${X(a)}" cy="${Y(v)}" r="4"/>`).join('');
    return `<svg class="hl-chart" viewBox="0 0 ${Wd + 12} ${Ht}" role="img" aria-label="${esc(kindName(k))}">${grid}${xs}${curves}${labels}${me}${dots}<text class="ax" x="${L}" y="${Ht - 0}" >${esc(t('hMonthsAxis'))}</text></svg>`;
  }

  // ----- screen -----
  function growthCard() {
    const s = settings(), ageNow = s.birthDate ? ageDaysAt(s.birthDate, Date.now()) : null;
    const pts = growthPoints(records, kind, s.birthDate, s.sex);
    const last = pts[pts.length - 1];
    const tabs = GROWTH.map((k) => `<button data-k="${k}" class="${k === kind ? 'on' : ''}">${ICON[k]} ${esc(kindName(k))}</button>`).join('');
    const head = last
      ? `<div class="hl-last"><b>${esc(show(kind, last.v, imperial()))}</b><span>${last.pct ? esc(pctText(last.pct, t)) + ' · ' : ''}${esc(dayFmt(last.at, true))}</span></div>`
      : `<p class="muted center">${t('hNoMeasures')}</p>`;
    let chart = '';
    if (ageNow == null) chart = `<p class="muted small center">${t('hNoBirth')}</p>`;
    else if (ageNow / 30.4375 > 24 && !pts.some((p) => p.pct)) chart = `<p class="muted small center">${t('hOver24')}</p>`;
    else chart = chartSvg(kind, pts, ageNow);
    const rows = ofKind(records, kind).slice(0, 6).map((r) => {
      const p = growthPoints([r], kind, s.birthDate, s.sex)[0];
      return `<button class="row" data-id="${esc(r.id)}"><span class="row-icon">${ICON[kind]}</span><span class="row-main"><b>${esc(show(kind, r.v, imperial()))}</b><small>${p?.pct ? esc(pctText(p.pct, t)) : ''}</small></span><span class="row-time">${esc(dayFmt(r.at, true))}</span></button>`;
    }).join('');
    return `<section class="card hl-card"><h3>${t('hGrowth')}</h3><div class="filters" id="hl-kinds">${tabs}</div>${head}${chart}${last && ageNow != null ? `<p class="muted small">${t('hPctNote')}</p>` : ''}${rows}</section>`;
  }

  function vaccineCard() {
    const v = vaccines(records, Date.now());
    const next = v.pending.map((r) => `<p class="hl-next">${esc(t('hNextVac', { n: r.name, d: dayFmt(r.due, true) }))}</p>`).join('');
    const list = allVac ? v.given : v.given.slice(0, 5);
    const rows = list.map((r) => `<button class="row" data-id="${esc(r.id)}"><span class="row-icon">${ICON.vaccine}</span><span class="row-main"><b>${esc(r.name)}</b>${r.note ? `<small>${esc(r.note)}</small>` : ''}</span><span class="row-time">${esc(dayFmt(r.at, true))}</span></button>`).join('');
    const more = v.given.length > 5 ? `<button class="ghost hl-more" id="hl-allvac">${allVac ? t('hLessAll') : t('hShowAll', { n: v.given.length })}</button>` : '';
    return `<section class="card hl-card" id="hl-vac"><h3>${t('hVaccines')}</h3>${next}${rows || `<p class="muted small">${t('hVacEmpty')}</p>`}${more}</section>`;
  }

  function medCard() {
    const since = Date.now() - 7 * DAY, all = ofKind(records, 'med');
    const names = [...new Map(all.map((r) => [(r.name || '').trim().toLowerCase(), r])).values()].slice(0, 5); // newest dose of each medicine
    const chips = names.map((r) => {
      const n = all.filter((x) => x.at >= since && (x.name || '').trim().toLowerCase() === (r.name || '').trim().toLowerCase()).length;
      return `<button class="hl-med" data-name="${esc(r.name)}" data-dose="${esc(r.dose || '')}"><b>${esc(r.name)}${r.dose ? ' · ' + esc(r.dose) : ''}</b><small>${esc(t('hMedLast', { a: ctx.ago(r.at) }))}${n ? ' · ' + esc(t('hMedCount', { n })) : ''}</small><span>+</span></button>`;
    }).join('');
    const rows = all.slice(0, 5).map((r) => `<button class="row" data-id="${esc(r.id)}"><span class="row-icon">${ICON.med}</span><span class="row-main"><b>${esc(r.name)}</b>${r.dose || r.note ? `<small>${esc([r.dose, r.note].filter(Boolean).join(' · '))}</small>` : ''}</span><span class="row-time">${esc(stamp(r.at))}</span></button>`).join('');
    return `<section class="card hl-card" id="hl-med"><h3>${t('hMeds')}</h3>${chips ? `<div class="hl-meds">${chips}</div>` : ''}${rows || `<p class="muted small">${t('hMedEmpty')}</p>`}</section>`;
  }

  function tempCard() {
    const all = ofKind(records, 'temp'), recent = all[0];
    const fever = recent && Date.now() - recent.at < DAY && hasFever(recent.v);
    const rows = all.slice(0, 5).map((r) => `<button class="row" data-id="${esc(r.id)}"><span class="row-icon">${ICON.temp}</span><span class="row-main"><b>${esc(show('temp', r.v, imperial()))}</b>${r.note ? `<small>${esc(r.note)}</small>` : ''}</span><span class="row-time">${esc(stamp(r.at))}</span></button>`).join('');
    return `<section class="card hl-card" id="hl-temp"><h3>${t('hTemp')}</h3>${fever ? `<p class="hl-fever">${esc(t('hFeverNote', { v: show('temp', FEVER_C, imperial()) }))}</p>` : ''}${rows || `<p class="muted small">${t('hTempEmpty')}</p>`}</section>`;
  }

  function render() {
    const box = $('#health-body'); if (!box) return;
    box.innerHTML = growthCard() + vaccineCard() + medCard() + tempCard() + `<p class="muted small center">${t('notMedical')}</p>`;
    box.querySelectorAll('#hl-kinds [data-k]').forEach((b) => b.onclick = () => { kind = b.dataset.k; render(); });
    $('#hl-allvac') && ($('#hl-allvac').onclick = () => { allVac = !allVac; render(); });
    box.querySelectorAll('.row[data-id]').forEach((row) => row.onclick = () => { const r = records.find((x) => x.id === row.dataset.id); if (r) openRecord(r); });
    box.querySelectorAll('.hl-med').forEach((b) => b.onclick = () => openMed(null, { name: b.dataset.name, dose: b.dataset.dose }));
  }

  // ----- sheets -----
  const actions = (isNew) => `<p class="error" id="herr"></p><div class="sheet-actions">${isNew ? `<button class="ghost" id="hc">${t('cancel')}</button>` : `<button class="danger" id="hd">${t('delete')}</button>`}<button class="primary" id="hv">${t('save')}</button></div>`;
  const wire = (s, r, build) => {
    s.querySelector('#hc')?.addEventListener('click', () => ctx.closeSheet());
    s.querySelector('#hd')?.addEventListener('click', () => { ctx.closeSheet(); ctx.act(() => delU(r), t('deleted')); });
    s.querySelector('#hv').onclick = () => {
      const out = build(s); if (!out) return;
      ctx.closeSheet(); ctx.act(() => (r ? updU(r, out) : addU(out)));
    };
  };
  const err = (s, msg) => { s.querySelector('#herr').textContent = msg; return null; };

  function openMeasure(r) { // new check-up: up to three measures at once; editing: the one tapped
    const ks = r ? [r.kind] : GROWTH, im = imperial();
    const fields = ks.map((k) => `<label class="field">${ICON[k]} ${esc(kindName(k))} (${unitLabel(k, im)})<input id="hm-${k}" type="number" inputmode="decimal" step="any" value="${r ? fromMetric(k, r.v, im) : ''}"></label>`).join('');
    ctx.openSheet(`<h3>${r ? esc(kindName(r.kind)) : t('hMeasureTitle')}</h3>
      <label class="field">${t('hWhen')}<input id="hm-at" type="datetime-local" value="${localInput(r ? r.at : Date.now())}"></label>${fields}${actions(!r)}`, (s) => {
      if (r) wire(s, r, (sh) => buildOne(sh, r));
      else {
        s.querySelector('#hc').onclick = () => ctx.closeSheet();
        s.querySelector('#hv').onclick = () => {
          const at = fromInput(s.querySelector('#hm-at').value) || Date.now(), out = [];
          for (const k of GROWTH) {
            const raw = s.querySelector('#hm-' + k).value.trim(); if (!raw) continue;
            const v = toMetric(k, +raw.replace(',', '.'), im);
            if (!inRange(k, v)) return err(s, t('hBadValue', { k: kindName(k) }));
            out.push({ kind: k, at, v });
          }
          if (!out.length) return err(s, t('hNeedOne'));
          ctx.closeSheet(); ctx.act(async () => { const undos = []; for (const o of out) undos.push(await addU(o)); return () => undos.forEach((u) => u()); });
        };
      }
    });
  }
  function buildOne(s, r) {
    const v = toMetric(r.kind, +s.querySelector('#hm-' + r.kind).value.replace(',', '.'), imperial());
    if (!inRange(r.kind, v)) return err(s, t('hBadValue', { k: kindName(r.kind) }));
    return { v, at: fromInput(s.querySelector('#hm-at').value) || r.at };
  }

  function openVaccine(r) {
    const names = ['BCG', 'Hepatitis B', 'Hexavalente', 'Pentavalente', 'Neumocócica', 'Rotavirus', 'Polio', 'Triple viral', 'Varicela', 'Influenza', 'Meningocócica', 'Hepatitis A', 'DTP'];
    ctx.openSheet(`<h3>${ICON.vaccine} ${t('hVaccines')}</h3>
      <label class="field">${t('hVaccineName')}<input id="hv-name" list="hv-names" maxlength="60" autocomplete="off" value="${esc(r?.name || '')}"><datalist id="hv-names">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist></label>
      <label class="field">${t('hVaccineGiven')}<input id="hv-at" type="date" value="${dateInput(r ? r.at : Date.now())}"></label>
      <label class="field">${t('hNextDose')}<input id="hv-due" type="date" value="${r?.due ? dateInput(r.due) : ''}"></label>
      <label class="field">${t('hNote')}<input id="hv-note" maxlength="200" value="${esc(r?.note || '')}"></label>${actions(!r)}`, (s) => {
      wire(s, r, (sh) => {
        const name = sh.querySelector('#hv-name').value.trim(); if (!name) return err(sh, t('hVaccineEmptyName'));
        const out = { kind: 'vaccine', name, at: fromDate(sh.querySelector('#hv-at').value) || Date.now(), due: fromDate(sh.querySelector('#hv-due').value) || null, note: sh.querySelector('#hv-note').value.trim() };
        if (r) return out;
        if (!out.due) delete out.due; if (!out.note) delete out.note; return out;
      });
    });
  }

  function openTemp(r) {
    const im = imperial();
    ctx.openSheet(`<h3>${ICON.temp} ${t('hTemp')}</h3>
      <label class="field">${t('hTempValue', { u: unitLabel('temp', im) })}<input id="ht-v" type="number" inputmode="decimal" step="0.1" value="${r ? fromMetric('temp', r.v, im) : ''}"></label>
      <label class="field">${t('hWhen')}<input id="ht-at" type="datetime-local" value="${localInput(r ? r.at : Date.now())}"></label>
      <label class="field">${t('hNote')}<input id="ht-note" maxlength="200" value="${esc(r?.note || '')}"></label>${actions(!r)}`, (s) => {
      wire(s, r, (sh) => {
        const v = toMetric('temp', +sh.querySelector('#ht-v').value.replace(',', '.'), im);
        if (!inRange('temp', v)) return err(sh, t('hBadValue', { k: t('hTemp') }));
        const note = sh.querySelector('#ht-note').value.trim();
        return { kind: 'temp', v, at: fromInput(sh.querySelector('#ht-at').value) || Date.now(), ...(r ? { note } : note ? { note } : {}) };
      });
    });
  }

  function openMed(r, preset) {
    const names = [...new Set(ofKind(records, 'med').map((x) => x.name))].slice(0, 12);
    const name = r?.name ?? preset?.name ?? '', dose = r?.dose ?? preset?.dose ?? '';
    ctx.openSheet(`<h3>${ICON.med} ${t('hMeds')}</h3>
      <label class="field">${t('hMedName')}<input id="hmd-name" list="hmd-names" maxlength="60" autocomplete="off" value="${esc(name)}"><datalist id="hmd-names">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist></label>
      <label class="field">${t('hMedDose')}<input id="hmd-dose" maxlength="40" value="${esc(dose)}"></label>
      <label class="field">${t('hWhen')}<input id="hmd-at" type="datetime-local" value="${localInput(r ? r.at : Date.now())}"></label>
      <label class="field">${t('hNote')}<input id="hmd-note" maxlength="200" value="${esc(r?.note || '')}"></label>${actions(!r)}`, (s) => {
      wire(s, r, (sh) => {
        const nm = sh.querySelector('#hmd-name').value.trim(); if (!nm) return err(sh, t('hMedEmptyName'));
        const ds = sh.querySelector('#hmd-dose').value.trim(), note = sh.querySelector('#hmd-note').value.trim();
        const out = { kind: 'med', name: nm, at: fromInput(sh.querySelector('#hmd-at').value) || Date.now() };
        if (r) return { ...out, dose: ds, note };
        if (ds) out.dose = ds; if (note) out.note = note; return out;
      });
    });
  }

  function openRecord(r) {
    if (r.kind === 'vaccine') openVaccine(r); else if (r.kind === 'temp') openTemp(r); else if (r.kind === 'med') openMed(r); else openMeasure(r);
  }

  // ----- report -----
  async function report() {
    let bytes;
    try {
      bytes = buildReport({ t, lang: ctx.lang(), settings: settings(), records, events: ctx.events(), now: Date.now(), imperial: imperial(), vol: ctx.vol, dur: ctx.dur, num: ctx.num, ageLabel: ctx.ageLabel });
    } catch (e) { console.error(e); return ctx.toast(t('hReportFail')); }
    const file = `cobijito-${(settings().babyName || 'informe').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'informe'}.pdf`;
    try {
      if (await native.sharePdf(bytes, file, t('hReport'))) return;
      const f = new File([bytes], file, { type: 'application/pdf' });
      if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: t('hReport') }); return; } catch (e) { if (e.name === 'AbortError') return; } }
      const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = file; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000); ctx.toast(t('hReportDone'));
    } catch (e) { if (e?.name !== 'AbortError') { console.error(e); ctx.toast(t('hReportFail')); } }
  }

  $('#hl-add-measure').onclick = () => openMeasure(null);
  $('#hl-add-vaccine').onclick = () => openVaccine(null);
  $('#hl-add-temp').onclick = () => openTemp(null);
  $('#hl-add-med').onclick = () => openMed(null);
  $('#btn-report').onclick = report;

  return { render, setRecords(rs) { records = rs; render(); }, get records() { return records; }, report };
}
