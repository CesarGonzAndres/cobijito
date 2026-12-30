// Night shifts on screen: the turn bar and the hand-over card on Home, the planner (Settings and first steps), the alarm when your turn
// starts, and the night quilt in Resumen. The rules of who has the shift live in shifts.js. `d` = what app.js lends us.
import { DEFAULT_SHIFTS, SLOT_MS, SLOTS, validShifts, shiftAt, nextTurn, rest, relay, otherRole } from './shifts.js';
import { quilt } from './quilt.js';
const ALERT_ID = 7006, MIN = 60000;

export function createShifts(d) {
  const { $, t, esc, clock, dur } = d;
  let doc = null, loaded = false, people = {}, unsub = null;
  const me = () => (d.store()?.role?.() === 'mama' ? 'mama' : 'papa');
  const roleName = (r) => t(r === 'mama' ? 'roleMama' : 'rolePapa');
  const name = (r) => people[r] || roleName(r);
  const active = () => d.on() && !d.isCare() && !!people[otherRole(me())] && validShifts(doc);
  const babyName = () => d.settings().babyName;

  // ----- data -----
  function start() {
    stop();
    if (!d.on() || d.isCare()) return;
    d.store().members().then((ms) => { people = Object.fromEntries(ms.filter((m) => m.role === 'mama' || m.role === 'papa').map((m) => [m.role, m.name])); d.render(); renderSettings(); }).catch((e) => console.warn('shifts', e.code));
    unsub = d.store().subscribeShifts((x) => {
      const before = doc?.last?.at; doc = x;
      const h = doc?.last;
      if (loaded && h && h.at !== before && h.to === me() && h.by !== me() && Date.now() - h.at < 10 * MIN) announce();
      loaded = true; d.render(); renderSettings();
    }, (e) => console.warn('shifts', e.code)); // quiet if the rules are not live yet
  }
  function stop() { unsub?.(); unsub = null; doc = null; loaded = false; people = {}; }
  const save = (patch) => d.store().saveShifts(patch);
  const give = (to, msg) => d.act(async () => { const before = doc?.last || null; await save({ last: { at: Date.now(), by: me(), to } }); return () => save({ last: before }); }, msg, 8000);

  // ----- the three lines -----
  function lines() {
    const r = relay(d.events());
    return [
      ['food', r.feed ? t('rlFed', { t: clock(r.feed.start), x: r.feed.type === 'nursing' ? `${t('nursing').toLowerCase()}${r.feed.end ? ' ' + dur(r.feed.end - r.feed.start) : ''}` : d.foodDetail(r.feed) }) : t('rlNoFed')],
      ['diaper', r.diaper ? t('rlDiaper', { t: clock(r.diaper.start), x: t(r.diaper.kind).toLowerCase() }) : t('rlNoDiaper')],
      ['sleep', r.state ? t(r.state.asleep ? 'rlAsleep' : 'rlAwake', { t: clock(r.state.since) }) : t('rlNoSleep')],
    ];
  }
  const title = () => (babyName() ? t('rlTitle', { n: babyName() }) : t('rlTitleNoName'));
  // The other one just handed over while this phone had the app open or in the background.
  function announce() { d.notify(ALERT_ID, title(), lines().map((x) => x[1]).join('\n')); }

  // ----- Home -----
  const seenKey = () => 'shiftSeen';
  function render(now = Date.now()) {
    const card = $('#relay'), bar = $('#turn'), home = $('#view-home');
    const sh = active() ? shiftAt(doc, now) : null, mine = sh?.role === me();
    const isNew = !!sh && mine && !sh.first && sh.by !== me() && +localStorage.getItem(seenKey()) !== sh.since;
    card.classList.toggle('hidden', !isNew); bar.classList.toggle('hidden', !sh || isNew);
    home.classList.toggle('has-relay', isNew); home.classList.toggle('has-turn', !!sh && !isNew);
    $('#shift-entry').classList.toggle('hidden', !(d.on() && !d.isCare() && loaded && people[otherRole(me())] && !validShifts(doc)));
    if (!sh) return;
    const other = name(otherRole(me()));
    if (isNew) {
      card.innerHTML = `<h2>${esc(title())}</h2>${lines().map(([k, x]) => `<p class="rl"><i class="${k}"></i><span>${esc(x)}</span></p>`).join('')}
        <p class="rl-by">${esc(t(sh.by ? 'rlBy' : 'rlPlan', { n: other, t: clock(sh.since) }))}</p><button class="primary wide" id="relay-ok">${esc(t('rlOk'))}</button>`;
      card.querySelector('#relay-ok').onclick = () => { localStorage.setItem(seenKey(), sh.since); render(); };
      return;
    }
    const sub = !mine && shiftAt(doc, sh.until)?.role === me() ? t('shYours', { t: clock(sh.until) }) : t('shUntil', { t: clock(sh.until) });
    const key = [mine, other, sub, t('shMine')].join('|');
    if (bar.dataset.k === key) return; bar.dataset.k = key; // do not rebuild a button someone may be pressing
    bar.innerHTML = `<span><b>${esc(mine ? t('shMine') : t('shOf', { n: other }))}</b><small>${esc(sub)}</small></span><button class="${mine ? 'primary' : 'ghost'}" id="turn-btn">${esc(mine ? t('shPass', { n: other }) : t('shTake'))}</button>`;
    bar.querySelector('#turn-btn').onclick = () => (mine ? give(otherRole(me()), t('shPassed', { n: other })) : give(me(), t('shTook')));
  }

  // The phone rings when the plan gives you the shift (only on phones with alerts turned on).
  function schedule(timers) {
    const at = active() && localStorage.getItem('notify') === '1' ? nextTurn(doc, Date.now(), me()) : null;
    if (d.native.isNative()) { if (at) d.native.scheduleAlert(ALERT_ID, at, t('shAlertTitle'), t('shAlertBody')).catch(() => {}); else d.native.cancelAlert(ALERT_ID); }
    else if (at) timers.push(setTimeout(() => d.notify(ALERT_ID, t('shAlertTitle'), lines().map((x) => x[1]).join('\n')), at - Date.now()));
  }

  // ----- planner: four stretches, tap to change who covers each one -----
  function planner(box, cur, onChange) {
    const draw = () => {
      const [h, m] = cur.from.split(':').map(Number), base = new Date(2000, 0, 3, h, m).getTime(), r = rest(cur);
      const say = (role) => esc(r[role].hours === 0 ? t('shNoRest', { n: name(role) }) : t(r[role].pieces > 1 ? 'shRestIn' : 'shRest', { n: name(role), h: r[role].hours, p: r[role].pieces }));
      box.innerHTML = `<label class="field"><span>${esc(t('shFrom'))}</span><input class="sh-from" type="time" value="${cur.from}"></label>
        <p class="sh-tap">${esc(t('shTap'))}</p>
        <div class="sh-night">${cur.slots.map((role, i) => `<button type="button" class="sh-slot ${role}" data-i="${i}"><span>${clock(base + i * SLOT_MS)} – ${clock(base + (i + 1) * SLOT_MS)}</span><b>${esc(name(role))}</b></button>`).join('')}</div>
        <p class="sh-rest">${say('mama')}. ${say('papa')}.</p>`;
      box.querySelector('.sh-from').onchange = (e) => { if (/^\d\d:\d\d$/.test(e.target.value)) { cur = { ...cur, from: e.target.value }; draw(); onChange(cur); } };
      box.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => { const i = +b.dataset.i; cur = { ...cur, slots: cur.slots.map((x, k) => (k === i ? otherRole(x) : x)) }; draw(); box.querySelector(`[data-i="${i}"]`).focus({ preventScroll: true }); onChange(cur); });
    };
    draw();
  }
  const clean = (x) => ({ on: x.on !== false, from: x.from || DEFAULT_SHIFTS.from, slots: x.slots?.length === SLOTS ? x.slots : DEFAULT_SHIFTS.slots });
  function renderSettings() {
    const f = $('#shifts-field'); f.classList.toggle('hidden', !d.on()); if (!d.on()) return;
    const on = !!doc?.on, box = $('#shifts-plan');
    $('#set-shifts').checked = on; box.classList.toggle('hidden', !on);
    $('#shifts-alone').classList.toggle('hidden', !loaded || !!people[otherRole(me())]);
    if (on && !box.contains(document.activeElement)) planner(box, clean(doc), (x) => save({ from: x.from, slots: x.slots }));
  }
  $('#set-shifts').onchange = (e) => save({ ...clean(doc || {}), on: e.target.checked });
  $('#shift-entry').onclick = () => { document.querySelector('nav [data-view=settings]').click(); $('#shifts-field').scrollIntoView({ block: 'center' }); };

  // ----- the night, woven (Resumen) -----
  function quiltCard() {
    const q = quilt(d.events(), Date.now(), d.night()); if (!q) return '';
    const what = (p) => (p.type === 'sleep' ? [t('sleep'), dur(p.ms)] : p.type === 'food' ? [t('food'), d.foodDetail(p.e)] : [t('diaper'), t(p.e.kind)]);
    const num = (v, l) => `<div><b>${esc(v)}</b><small>${esc(l)}</small></div>`;
    return `<section class="card quilt-card"><h3>${esc(t(q.running ? 'qRunning' : 'qTitle'))}</h3>
      <div class="q-nums">${num(dur(q.sleepMs), t('qSlept'))}${num(dur(q.longestMs), t('qLongest'))}${num(q.feeds, t('qFeeds'))}</div>
      <div class="quilt">${q.patches.map((p) => { const [a, b] = what(p); return `<div class="patch ${p.type}" style="flex-grow:${(1 + (p.ms || 0) / (45 * MIN)).toFixed(2)}"><b>${esc(a)}</b>${clock(p.at)}<br>${esc(b)}</div>`; }).join('')}</div>
      <p class="muted small">${esc(t('qNote'))}</p></section>`;
  }
  return { start, stop, render, renderSettings, schedule, planner, quiltCard, save: (x) => save(clean(x)), DEFAULT: DEFAULT_SHIFTS };
}
