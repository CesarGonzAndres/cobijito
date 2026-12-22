// Round 24-hour clock for Home: midnight at the bottom, noon at the top. The outer ring shows night and day,
// the middle ring what was logged today, the badges inside where her own pattern says the next feed, nap and
// bedtime probably are. Pure: returns an SVG string, no DOM access.
const DAY = 86400000, MIN = 60000;
const C = 120;
const minOf = (ts) => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };
const ang = (m) => (m / 1440) * 360 + 180; // degrees clockwise from the top
const pt = (a, r) => { const x = (a * Math.PI) / 180; return [C + r * Math.sin(x), C - r * Math.cos(x)]; };
const f = (n) => n.toFixed(1);
function arc(a0, a1, r) { // clockwise arc from a0 to a1 degrees
  let span = (a1 - a0) % 360; if (span <= 0) span += 360;
  const [x0, y0] = pt(a0, r), [x1, y1] = pt(a0 + span, r);
  return `M${f(x0)} ${f(y0)} A${r} ${r} 0 ${span > 180 ? 1 : 0} 1 ${f(x1)} ${f(y1)}`;
}
const startOfDay = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };

// opts: { events, now, night:{from,to} minutes, preds:[{kind,at,late}], icon(name,size), label(kind) }
export function dayClockSvg({ events, now, night, preds, icon, label }) {
  const nightA0 = ang(night.from), nightA1 = ang(night.to);
  const dayA0 = nightA1, dayA1 = nightA0;
  const mid = (a0, a1) => { let s = (a1 - a0) % 360; if (s <= 0) s += 360; return a0 + s / 2; };
  const ring = (a0, a1, cls) => `<path d="${arc(a0, a1, 108)}" class="dc-ring ${cls}"/>`;
  let s = `<svg class="dayclock" viewBox="0 0 240 240" role="img" aria-label="${label('clock')}">`;
  s += ring(dayA0, dayA1, 'day') + ring(nightA0, nightA1, 'night');
  const [sx, sy] = pt(mid(dayA0, dayA1), 108), [mx, my] = pt(mid(nightA0, nightA1), 108);
  s += `<g class="dc-glyph day" transform="translate(${f(sx - 9)} ${f(sy - 9)})">${icon('sun', 18)}</g>`;
  s += `<g class="dc-glyph night" transform="translate(${f(mx - 9)} ${f(my - 9)})">${icon('moon', 18)}</g>`;
  // hour ticks every hour, numbers every 3 h (0 = midnight at the bottom, 12 = noon at the top)
  for (let h = 0; h < 24; h++) {
    const a = ang(h * 60), big = h % 3 === 0, [x0, y0] = pt(a, big ? 87 : 90), [x1, y1] = pt(a, 94);
    s += `<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}" class="dc-tick${big ? ' big' : ''}"/>`;
    if (big) { const [lx, ly] = pt(a, 77); s += `<text x="${f(lx)}" y="${f(ly)}" class="dc-num" text-anchor="middle" dominant-baseline="central">${h}</text>`; }
  }
  // today so far: sleeps as arcs, feeds as dots
  const t0 = startOfDay(now);
  for (const e of events) {
    if (e.type === 'sleep') {
      const a = Math.max(e.start, t0), b = Math.min(e.end ?? now, now);
      if (b - a >= 5 * MIN && b <= t0 + DAY) s += `<path d="${arc(ang(minOf(a)), ang(minOf(a)) + ((b - a) / DAY) * 360, 96)}" class="dc-sleep"/>`;
    } else if ((e.type === 'nursing' || e.type === 'bottle') && e.start >= t0 && e.start <= now) {
      const [x, y] = pt(ang(minOf(e.start)), 96); s += `<circle cx="${f(x)}" cy="${f(y)}" r="3.6" class="dc-feed"/>`;
    }
  }
  // what probably comes next
  const ICON = { feed: 'bottle', nap: 'moonDay', bed: 'moon' };
  let placed = [];
  for (const p of preds) {
    let a = ang(minOf(p.at));
    for (const q of placed) if (Math.abs(((a - q + 540) % 360) - 180) < 22) a = q + 24; // nudge so badges do not stack
    placed.push(a);
    const [x, y] = pt(a, 56);
    s += `<g class="dc-pred k-${p.kind}${p.late ? ' late' : ''}" transform="translate(${f(x - 14)} ${f(y - 14)})"><title>${label(p.kind)}</title><circle cx="14" cy="14" r="14"/><g transform="translate(5 5)">${icon(ICON[p.kind], 18)}</g></g>`;
  }
  // hands: short hour hand (one turn a day), long minute hand (one turn an hour)
  const m = minOf(now), [hx, hy] = pt(ang(m), 36), [nx, ny] = pt((m % 60) * 6, 48);
  s += `<line x1="${C}" y1="${C}" x2="${f(hx)}" y2="${f(hy)}" class="dc-hand hour"/><line x1="${C}" y1="${C}" x2="${f(nx)}" y2="${f(ny)}" class="dc-hand min"/><circle cx="${C}" cy="${C}" r="5" class="dc-hub"/></svg>`;
  return s;
}
