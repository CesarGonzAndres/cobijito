// Home "sky": a half circle with the sun crossing it by day and the moon by night, so day or night and how far along
// we are read at a glance with no legend. Logged sleeps and feeds sit on the path, dashed bubbles are what probably
// comes next (from her own pattern). Pure: returns an SVG string and a phase object, no DOM access.
const MIN = 60000, DAY = 86400000;
const CX = 170, CY = 165, R = 140;
const f = (n) => n.toFixed(1);
const at = (ts, a, r) => { const x = (a * Math.PI) / 180; return [CX + r * Math.sin(x), CY - r * Math.cos(x)]; };
const startOfDay = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
const hm = (ts) => { const d = new Date(ts); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

// The day or night we are in: { day, from, to } as timestamps. night = { from, to } in minutes since midnight.
export function phase(now, night) {
  const d0 = startOfDay(now), nf = night.from * MIN, nt = night.to * MIN;
  const crosses = night.from > night.to;
  // candidate boundaries: sunrise = night.to, sunset = night.from, around today
  for (const base of [d0 - DAY, d0, d0 + DAY]) {
    const rise = base + nt, set = base + nf;
    const dayEnd = set > rise ? set : set + DAY;
    if (now >= rise && now < dayEnd) return { day: true, from: rise, to: dayEnd };
  }
  for (const base of [d0 - DAY, d0, d0 + DAY]) {
    const set = base + nf, rise = crosses || nt <= nf ? base + DAY + nt : base + nt;
    if (now >= set && now < rise) return { day: false, from: set, to: rise };
  }
  return { day: true, from: d0 + nt, to: d0 + nf };
}

// opts: { events, now, night, preds:[{kind,at,late}], icon(name,size) }
export function skySvg({ events, now, night, preds, icon }) {
  const ph = phase(now, night), span = ph.to - ph.from;
  const pos = (ts) => Math.min(1, Math.max(0, (ts - ph.from) / span));
  const ang = (ts) => -90 + pos(ts) * 180;
  const id = ph.day ? 'skyd' : 'skyn';
  let s = `<svg class="sky ${ph.day ? 'day' : 'night'}" viewBox="0 -40 340 240" role="img" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${ph.day ? '<stop offset="0" stop-color="#2d5a8f"/><stop offset="1" stop-color="#f0b36a"/>' : '<stop offset="0" stop-color="#0b0e22"/><stop offset="1" stop-color="#2a2370"/>'}</linearGradient></defs>`;
  s += `<path d="M${CX - R - 14} ${CY} A${R + 14} ${R + 14} 0 0 1 ${CX + R + 14} ${CY} Z" fill="url(#${id})"/>`;
  if (!ph.day) for (const [x, y, r] of [[60, 100, 1.4], [92, 56, 1.8], [128, 92, 1.2], [205, 44, 1.6], [250, 84, 1.3], [290, 122, 1.8], [160, 70, 1.1], [60, 138, 1.2], [270, 50, 1.2]]) s += `<circle cx="${x}" cy="${y}" r="${r}" fill="#e8e8ff" opacity=".8"/>`;
  const [ax, ay] = at(0, -90, R), [bx, by] = at(0, 90, R);
  s += `<path d="M${f(ax)} ${f(ay)} A${R} ${R} 0 0 1 ${f(bx)} ${f(by)}" fill="none" stroke="#ffffff66" stroke-width="2" stroke-dasharray="3 6"/><line x1="12" y1="${CY}" x2="328" y2="${CY}" stroke="#ffffff66" stroke-width="2"/>`;
  // how far along we are: the part already travelled is solid, and a needle from the middle points at the sun or moon
  const [nx, ny] = at(0, ang(now), R), [mx, my] = at(0, ang(now), 54), [ex, ey] = at(0, ang(now), R - 22);
  if (pos(now) > 0.01) s += `<path d="M${f(ax)} ${f(ay)} A${R} ${R} 0 0 1 ${f(nx)} ${f(ny)}" fill="none" stroke="#ffffffcc" stroke-width="4" stroke-linecap="round"/>`;
  s += `<line class="sky-needle" x1="${f(mx)}" y1="${f(my)}" x2="${f(ex)}" y2="${f(ey)}" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="${CX}" cy="${CY}" r="5" fill="#fff"/>`;
  // hour labels sit OUTSIDE the arc (about every 3 h) with a small tick, so nothing covers them
  const n3 = Math.max(2, Math.round(span / (3 * 60 * MIN)));
  for (let i = 1; i < n3; i++) {
    const ts = ph.from + (span / n3) * i, a = ang(ts), [x, y] = at(0, a, R + 28), [x0, y0] = at(0, a, R + 6), [x1, y1] = at(0, a, R + 14);
    s += `<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}" stroke="#ffffff99" stroke-width="2"/><text x="${f(x)}" y="${f(y)}" class="sky-h" text-anchor="middle" dominant-baseline="central">${hm(ts)}</text>`;
  }
  s += `<text x="14" y="${CY + 18}" class="sky-e">${hm(ph.from)}</text><text x="326" y="${CY + 18}" class="sky-e" text-anchor="end">${hm(ph.to)}</text>`;
  // what is logged in this day / night
  const marks = [];
  for (const e of events) {
    if (e.type === 'sleep') { const a = Math.max(e.start, ph.from); if (a < Math.min(e.end ?? now, now) && a <= ph.to) marks.push({ ts: a, ic: 'moonDay', kind: 'sleep' }); }
    else if ((e.type === 'nursing' || e.type === 'bottle') && e.start >= ph.from && e.start <= now) marks.push({ ts: e.start, ic: 'bottle', kind: 'feed' });
  }
  const placed = [{ a: ang(now), r: R }]; // the sun/moon is placed first, so a bubble due about now steps inward instead of hiding under it
  const put = (ts, r) => { // keep bubbles from sitting on each other: step inwards when two are close
    let rad = r; const a = ang(ts);
    for (const q of placed) if (Math.abs(q.a - a) < 13 && Math.abs(q.r - rad) < 22) rad -= 24;
    placed.push({ a, r: rad }); return at(0, a, Math.max(rad, 50));
  };
  for (const m of marks) { const [x, y] = put(m.ts, R); s += `<g class="sky-log ${m.kind}"><circle cx="${f(x)}" cy="${f(y)}" r="10"/><g transform="translate(${f(x - 7)} ${f(y - 7)})">${icon(m.ic, 14)}</g></g>`; }
  for (const p of preds) {
    if (p.at > ph.to) continue;
    const [x, y] = put(p.at, R); s += `<g class="sky-pred k-${p.kind}${p.late ? ' late' : ''}"><circle cx="${f(x)}" cy="${f(y)}" r="15"/><g transform="translate(${f(x - 9)} ${f(y - 9)})">${icon({ feed: 'bottle', nap: 'moonDay', bed: 'moon' }[p.kind], 18)}</g></g>`;
  }
  // the sun or moon: where we are now
  const [px, py] = at(0, ang(now), R);
  s += `<g class="sky-now ${ph.day ? 'sun' : 'moon'}"><circle cx="${f(px)}" cy="${f(py)}" r="19"/><g transform="translate(${f(px - 13)} ${f(py - 13)})">${icon(ph.day ? 'sun' : 'moon', 26)}</g></g></svg>`;
  return { svg: s, day: ph.day };
}
const _esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
