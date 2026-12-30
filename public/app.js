import './monitor.js';
import { t, setLang, setSex, getLang, applyStatic } from './i18n.js';
import { createStore, isLocal } from './store.js';
import { appConfig } from './app-config.js';
import { inviteUrl } from './invite-link.js';
import * as purchases from './purchases.js';
import * as native from './native.js';
import { summary, periodStats, nightOf, nightOverlap, sleepToday, lastNapsByDay, dayVsNight, WAKING_CAP } from './stats.js';
import { sleepLabels, windowNumber, morningWake, isNightSleep } from './naps.js';
import { pattern, HOWS } from './pattern.js';
import { learned } from './learned.js';
import { upcoming } from './rhythm.js';
import { bedPlan, newPlan, STEPS, EVERY } from './bedplan.js';
import { skySvg } from './dayclock.js';
import { dayPlan } from './dayplan.js';
import { friendly } from './errors.js';
import { renderAvatar } from './avatar.js';
import { icon } from './icons.js';
// One-tap night wakings: logged while a night sleep runs. Hidden for families until appConfig.nightWakings is true (the rules that accept
// type 'waking' must be live first). Preview: open the app with ?wakings=1 once (?wakings=0 clears it).
if (location.search.includes('wakings=')) localStorage.setItem('wakings', location.search.includes('wakings=1') ? '1' : '0');
const wakingsOn = () => appConfig.nightWakings || localStorage.getItem('wakings') === '1';
const CALMS = ['pacifier', 'settled', 'fed'];
// There is no pacifier emoji (the bottle one reads as food), so it is drawn.
const PACIFIER = '<svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true"><circle cx="20" cy="28" r="8" fill="none" stroke="#8fc4c9" stroke-width="3.4"/><path d="M3.5 14.5C3.5 9 9 7 14.5 8.4c3.2.8 7.8.8 11 0C31 7 36.5 9 36.5 14.5c0 5.2-5.5 8.5-16.5 8.5S3.5 19.7 3.5 14.5z" fill="#ffb3c7" stroke="#e8809f" stroke-width="1.6" stroke-linejoin="round"/><circle cx="20" cy="15.2" r="4.8" fill="#ffd98a" stroke="#e0a93a" stroke-width="1.6"/><ellipse cx="9.5" cy="14.5" rx="2.2" ry="1.8" fill="#e8809f"/><ellipse cx="30.5" cy="14.5" rx="2.2" ry="1.8" fill="#e8809f"/></svg>';
const CALM_ICON = { pacifier: PACIFIER, settled: '💤', fed: '🤱' };
import { BANDS, SOURCES, bandFor, sleepRef, wakeRange as refWake, feedRef, bandStart } from './refs.js';
import * as R from './rewards.js';
import { createHealth } from './healthview.js';
import { createShifts } from './shiftview.js';
import { cfg as alertCfg, computeAlerts, napTarget, MARGINS, KEYS as ALERT_KEYS } from './alerts.js';
const isNightNow = (settings) => nightOverlap(Date.now(), Date.now() + 60000, nightOf(settings)) > 0;

const $ = (s) => document.querySelector(s);
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
let store, events = [], settings = {}, unsub = null, babies = [], older = [], planInfo = null;
const loaded = () => [...events, ...older]; // live window + pages fetched from History

// ---------- formatting ----------
function dur(ms) {
  ms = Math.max(0, ms);
  if (ms < MIN) return getLang() === 'es' ? '<1m' : '<1m';
  const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / HOUR), m = Math.floor((ms % HOUR) / MIN);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${m}m`;
}
const ago = (ts) => (Date.now() - ts < MIN ? t('justNow') : t('ago', { t: dur(Date.now() - ts) }));
const clock = (ts) => new Date(ts).toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit' });
const sideName = (s) => t(s === 'L' ? 'left' : 'right');
const other = (s) => (s === 'L' ? 'R' : 'L');
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
// Milk amounts are stored in ml; this device can show them in fluid ounces instead (a setting, like the language).
const OZ = 29.5735;
let unit = localStorage.getItem('unit') || (navigator.language === 'en-US' ? 'oz' : 'ml');
const vnum = (ml) => (unit === 'oz' ? Math.round((ml / OZ) * 10) / 10 : Math.round(ml));
const vol = (ml) => `${vnum(ml)} ${unit}`;
const toMl = (v) => (unit === 'oz' ? Math.round(v * OZ) : Math.round(v));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- derived state ----------
const ofType = (type) => events.filter((e) => e.type === type); // events are newest first
const running = (type) => ofType(type).find((e) => e.end == null);
const lastDone = (type) => ofType(type).find((e) => e.end != null);
function todayCount(type) {
  const t0 = startOfToday();
  const list = ofType(type).filter((e) => e.start >= t0);
  if (type !== 'nursing') return list.length;
  // a side switch creates a new entry right after the last one; count it as one feed
  return list.filter((e, i) => { const prev = list[i + 1]; return !(prev && prev.end && e.start - prev.end < 5 * MIN); }).length;
}

// Awake windows = gaps between consecutive sleeps (newest first). The current one has end=null.
function wakeWindows() {
  const sleeps = ofType('sleep');
  const out = [];
  sleeps.forEach((s, i) => {
    if (s.end == null) return;
    const next = sleeps.slice(0, i).reverse().find((x) => x.start >= s.end); // the sleep right after this one
    // Awake windows are a daytime idea: skip night wakings = a gap that mostly falls in the night hours AND follows a night sleep.
    // A gap after a daytime nap stays (e.g. awake 19:30-22:30 before a late bedtime), so "estuvo despierta" is never lost.
    const end = next ? next.start : Date.now(), night = nightOf(settings);
    const afterNightSleep = nightOverlap(s.start, s.end, night) * 2 >= s.end - s.start;
    if (afterNightSleep && end > s.end && nightOverlap(s.end, end, night) * 2 >= end - s.end) return;
    out.push({ id: 'wake-' + s.id, type: 'wake', start: s.end, end: next ? next.start : null });
  });
  return out;
}

// ---------- wake window by age ----------
// Reference tables (wake windows, naps, sleep, feeds) and their sources live in refs.js.
function ageDays(birthDate = settings.birthDate) {
  if (!birthDate) return null;
  const b = new Date(birthDate + 'T00:00:00').getTime();
  return Math.max(0, Math.floor((Date.now() - b) / DAY));
}
function ageLabel(d) {
  if (d == null) return '';
  if (d < 60) { const w = Math.floor(d / 7); return t('ageWeeks', { w, d: d % 7 }); }
  const m = Math.floor(d / 30.44); const w = Math.floor((d - m * 30.44) / 7);
  return t('ageMonths', { m, w });
}
const wakeRange = () => refWake(ageDays());
// When the next nap should start, based on when she woke up. Null if asleep or unknown.
function nextNap() {
  const r = wakeRange(); if (!r || running('sleep')) return null;
  const last = lastDone('sleep'); if (!last) return null;
  return { from: last.end + r.min, to: last.end + r.max };
}
// ---------- alerts: nap timer, sleep window, feeds ----------
// What to alert and with which margin is a family setting (settings.alerts, see alerts.js). Whether this phone may show
// notifications is a per-device switch ('notify'). A fully closed web app can't be woken without a push server,
// so on the web alerts show while the app is open or in the background; the installed phone app uses local alarms.
const legacyNotify = () => ({ sleepWindow: localStorage.getItem('notify') === '1' });
// A running bedtime plan (settings.bedPlan, see bedplan.js) replaces her usual bedtime for the home sky and the bed alert.
const withBedPlan = (pat, now) => { const bp = bedPlan(settings.bedPlan, now); return bp ? { ...pat, bedMin: bp.min, planned: true, planWakeMin: bp.wake ? bp.wake.min : null } : pat; };
const alertConfig = (key) => alertCfg(settings, key, legacyNotify());
function currentAlerts() {
  const now = Date.now(), night = nightOf(settings);
  const pat = withBedPlan(pattern(events, now, night), now), { napMs, wakeMs, feedMs, bedMin } = pat;
  return computeAlerts({ events, settings, now, ageDays: ageDays(), napMs, wakeMs, feedMs, bedMin, bedPlanned: !!pat.planned, night, legacy: legacyNotify() });
}
// The running nap's timer, or null when it is a night sleep or the nap alert is off.
function napTimer() {
  const all = currentAlerts(), a = all.find((x) => x.key === 'lastNap') || all.find((x) => x.key === 'nap'); if (!a) return null;
  return { due: a.due, ms: a.ms, source: a.source, last: a.key === 'lastNap', bed: a.bed };
}
const napBy = (n) => (n.last ? ' · ' + t('napLastSub', { b: clock(n.bed) }) : t('napBy_' + n.source));
const napLine = (n, now = Date.now()) => now < n.due
  ? t('napTimerLeft', { a: clock(n.due), in: dur(n.due - now) }) + napBy(n)
  : t('napTimerDone', { d: dur(now - (n.due - n.ms)) }) + napBy(n);
// Nap countdown card: a ring that fills as the nap goes on, the suggested wake-up time, and how long is left.
const RING = 2 * Math.PI * 27;
function napCardHtml(n, now) {
  const late = now >= n.due, frac = Math.min(1, Math.max(0, (now - (n.due - n.ms)) / n.ms));
  const by = napBy(n).replace(/^ · /, '');
  return `<svg class="ring" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="27" class="ring-bg"/><circle cx="32" cy="32" r="27" class="ring-fg" stroke-dasharray="${RING.toFixed(1)}" stroke-dashoffset="${((1 - frac) * RING).toFixed(1)}" transform="rotate(-90 32 32)"/></svg>
    <div class="nc-text"><small class="nc-label">${esc(late ? t('napGentle') : t(n.last ? 'napLastLabel' : 'napWakeAt'))}</small>
      <b class="nc-big">${esc(late ? t('napDoneLine', { d: dur(now - (n.due - n.ms)) }) : clock(n.due))}</b>
      <small class="nc-sub">${esc(late ? clock(n.due) + ' · ' + by : t('napLeftShort', { in: dur(n.due - now) }) + ' · ' + by)}</small></div>`;
}
function renderNap() {
  const el = $('#nap'), tile = document.querySelector('[data-type=sleep]'), card = $('#napcard');
  tile.classList.remove('due');
  const timer = running('sleep') ? napTimer() : null;
  card.classList.toggle('hidden', !timer);
  if (timer) { // a nap is running: countdown to the suggested wake-up
    const now = Date.now(), late = now >= timer.due;
    el.classList.add('hidden');
    card.className = 'napcard' + (late ? ' due' : ''); card.innerHTML = napCardHtml(timer, now);
    if (late) tile.classList.add('due');
    return;
  }
  const n = nextNap();
  if (!n) { el.classList.add('hidden'); return; }
  const now = Date.now();
  let msg, cls = '';
  if (now < n.from) msg = t('napSoon', { a: clock(n.from), b: clock(n.to), in: dur(n.from - now) });
  else if (now <= n.to) { msg = t('napNow', { b: clock(n.to) }); cls = 'due'; }
  else { msg = t('napLate', { t: dur(now - n.to) }); cls = 'late'; }
  const pw = pattern(events, now, nightOf(settings)).wakeMs;
  el.className = 'nap ' + cls;
  const main = document.createElement('b'); main.textContent = msg; el.replaceChildren(main);
  if (pw) { const s = document.createElement('small'); s.textContent = t('patHome', { t: dur(pw) }); el.append(s); }
  if (cls) tile.classList.add('due');
}

const ALERT_ID = { sleepWindow: 7001, nap: 7002, feed: 7003, bed: 7004, lastNap: 7005 }; // 7001 kept: it is the old nap-window reminder
function alertText(a) {
  const n = settings.babyName || t('appName');
  if (a.key === 'nap') return [t('alertNapTitle', { n }), t('alertNapBody', { d: dur(a.at - (a.due - a.ms)) })];
  if (a.key === 'lastNap') return [t('alertLastNapTitle', { n }), t('alertLastNapBody', { b: clock(a.bed) })];
  if (a.key === 'bed') return [t('alertBedTitle', { n }), t(a.source === 'plan' ? 'alertBedPlanBody' : 'alertBedBody', { b: clock(a.due) })];
  if (a.key === 'feed') return [t('alertFeedTitle', { n }), t('alertFeedBody', { d: dur(a.due - a.since) }) + (a.source === 'pattern' ? t('alertByPattern') : '')];
  return [t('napAlertTitle', { n }), t('napAlertBody', { b: clock(a.to) }) + (a.source === 'pattern' ? t('alertByPattern') : '')];
}
let alertTimers = [];
async function showAlert(a) {
  const [title, body] = alertText(a);
  if (document.visibilityState === 'visible') { toast(`${title} · ${body}`, null, 6000, true); vibrate(); return; } // already looking at the app
  if (native.isNative() || localStorage.getItem('notify') !== '1' || window.Notification?.permission !== 'granted') return;
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg) reg.showNotification(title, { body, icon: 'icons/icon-192.png', tag: a.key, renotify: true });
  else new Notification(title, { body });
}
function scheduleAlerts() {
  alertTimers.forEach(clearTimeout); alertTimers = [];
  const list = currentAlerts().filter((a) => a.at > Date.now()), phone = localStorage.getItem('notify') === '1';
  for (const key of ALERT_KEYS) {
    const a = list.find((x) => x.key === key);
    if (native.isNative()) { // inside the app the reminder is a phone alarm, so it also rings with the app closed
      if (a && phone) native.scheduleAlert(ALERT_ID[key], a.at, ...alertText(a)).catch(() => {}); else native.cancelAlert(ALERT_ID[key]);
    }
    const wait = a ? a.at - Date.now() : 0;
    if (a && wait < 2 ** 31 - 1) alertTimers.push(setTimeout(() => showAlert(a), wait));
  }
  shifts.schedule(alertTimers);
}

// The "she woke up" button: only while a night sleep is running, so Home stays quiet the rest of the day.
// One tap opens a waking (she is AWAKE: Home says so, with the time since she woke). The same button then reads "back to sleep".
const openWaking = (sleepRun) => (sleepRun ? ofType('waking').find((w) => w.end == null && w.start >= sleepRun.start) : null);
function renderWaking(sleepRun) {
  const btn = $('#waking-btn');
  const show = wakingsOn() && !!sleepRun && isNightSleep(sleepRun, nightOf(settings));
  btn.classList.toggle('hidden', !show);
  if (!show) return;
  const ow = openWaking(sleepRun);
  const n = ofType('waking').filter((w) => w.start >= sleepRun.start).length;
  const label = ow ? t('wakingBack') : t('wakingBtn') + (n ? ` · ${t('wakingCount', { n })}` : '');
  btn.classList.toggle('back', !!ow);
  if (btn.dataset.k !== label) { btn.dataset.k = label; btn.textContent = label; }
}
// She is up in the middle of the night: log it with one tap (open waking; the sleep keeps its start).
function onWakingStart() { act(() => addU({ type: 'waking', start: Date.now(), end: null }), t('wakingLogged')); }
// Closes every open waking of this night.
const closeWakings = async (sleepRun, at, calm) => {
  const undos = [];
  for (const w of ofType('waking').filter((x) => x.end == null && x.start >= (sleepRun?.start ?? 0))) {
    undos.push(await updU(w, { end: Math.max(w.start, at), ...(calm ? { calm } : {}) }));
  }
  return () => undos.forEach((u) => u());
};
// Ends the running sleep (she is up for good). If she was already awake in the night, the sleep ended when she woke.
// Closes any other open sleep too (both phones may have started one).
function endSleepNow() {
  const r = running('sleep'); if (!r) return;
  const ow = openWaking(r);
  act(async () => {
    const at = ow ? ow.start : Date.now();
    for (const o of ofType('sleep').filter((x) => x.end == null && x.id !== r.id)) await store.update(o.id, { end: at });
    const u1 = await updU(r, { end: at });
    const u2 = ow ? await delU(ow) : () => {};
    return () => { u2(); u1(); };
  }, t('stopSleep'), 12000);
}
// Bottom sheet when she is back asleep: how did she settle? One tap closes the waking (big buttons, one hand in the dark).
function onWakingBack() {
  const r = running('sleep'); if (!r) return;
  const back = (calm) => { closeSheet(); act(() => closeWakings(r, Date.now(), calm), t('wakingBackLogged')); if (calm === 'fed') setTimeout(() => onFood(), 350); };
  openSheet(`<h3>${t('wakingBack')}</h3><p class="muted center">${t('wakingQ')}</p>
    <div class="calm-list">${CALMS.map((c) => `<button class="calm" data-c="${c}"><span class="calm-ic">${CALM_ICON[c]}</span>${t('calm_' + c)}</button>`).join('')}</div>
    <div class="sheet-actions"><button class="ghost" id="calm-skip">${t('wakingJustLog')}</button></div>
    <button class="calm calm-up" id="calm-up"><span class="calm-ic">☀️</span>${t('wakingStayUp')}</button>`, (s) => {
    s.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => back(b.dataset.c));
    s.querySelector('#calm-skip').onclick = () => back(null);
    s.querySelector('#calm-up').onclick = () => { closeSheet(); endSleepNow(); };
  });
}
function onWaking() { if (openWaking(running('sleep'))) onWakingBack(); else onWakingStart(); }
$('#waking-btn').onclick = onWaking;

// ---------- home ----------
// Two boxes that are always on screen: how long she slept and how long she's been awake.
// The one that is happening now is highlighted; the other shows the last finished one.
function setStrip(boxes) {
  const el = $('#strip');
  el.classList.toggle('hidden', !boxes);
  document.querySelector('.hero').classList.toggle('has-strip', !!boxes); // the boxes replace the big number
  if (!boxes) return;
  el.innerHTML = boxes.map((b) => `<div class="box ${b.on ? 'on' : ''}"><small>${b.icon} ${esc(b.label)}</small><b>${esc(b.val)}</b><small>${esc(b.sub)}</small></div>`).join('');
}

// A tile's second line: what it is (bold) and, dimmer underneath, the details.
function setSub(sel, main, dim = '') {
  const el = $(sel); if (el.dataset.k === main + '|' + dim) return; el.dataset.k = main + '|' + dim;
  const a = document.createElement('span'); a.className = 'sub-main'; a.textContent = main;
  const kids = [a]; if (dim) { const d = document.createElement('span'); d.className = 'sub-dim'; d.textContent = dim; kids.push(d); }
  el.replaceChildren(...kids);
}
function setIcon(sel, name) { const el = $(sel); if (el.dataset.i !== name) { el.dataset.i = name; el.innerHTML = icon(name, 34); } }
function renderSync() { const el = $('#sync'); el.title = el.lastElementChild.textContent = t(el.classList.contains('pending') ? 'syncPending' : 'syncOk'); }
function renderHome() {
  const now = Date.now();
  renderSync();
  renderLock();
  const sleepRun = running('sleep'), sleepLast = lastDone('sleep');
  const awakeNight = wakingsOn() ? openWaking(sleepRun) : null;
  if (sleepRun && awakeNight) {
    $('#hero-label').textContent = t('awakeNightFor');
    $('#hero-time').textContent = dur(now - awakeNight.start);
    $('#hero-sub').textContent = t('awakeNightSub', { t: clock(awakeNight.start), b: clock(sleepRun.start) });
    setStrip([
      { icon: '☾', label: t('nightSleep'), val: dur(awakeNight.start - sleepRun.start), sub: t('bedAt', { t: clock(sleepRun.start) }) },
      { on: true, icon: '☀', label: t('awakeNightShort'), val: dur(now - awakeNight.start), sub: t('since', { t: clock(awakeNight.start) }) },
    ]);
  } else if (sleepRun) {
    $('#hero-label').textContent = t('asleepFor');
    $('#hero-time').textContent = dur(now - sleepRun.start);
    const w = wakeWindows().find((x) => x.end === sleepRun.start);
    const nightRun = isNightSleep(sleepRun, nightOf(settings), now);
    const bedSub = nightRun ? t('bedAt', { t: clock(sleepRun.start) }) : t('since', { t: clock(sleepRun.start) });
    $('#hero-sub').textContent = bedSub;
    setStrip([
      { on: true, icon: '☾', label: nightRun ? t('nightSleep') : t('sleeping'), val: dur(now - sleepRun.start), sub: bedSub },
      { icon: '☀', label: t('wasAwake'), val: w ? dur(w.end - w.start) : '–', sub: w ? `${clock(w.start)}–${clock(w.end)}` : '' },
    ]);
  } else if (sleepLast) {
    $('#hero-label').textContent = t('awakeFor');
    $('#hero-time').textContent = dur(now - sleepLast.end);
    $('#hero-sub').textContent = t('since', { t: clock(sleepLast.end) });
    setStrip([
      { icon: '☾', label: t('slept'), val: dur(sleepLast.end - sleepLast.start), sub: `${clock(sleepLast.start)}–${clock(sleepLast.end)}` },
      { on: true, icon: '☀', label: t('wake'), val: dur(now - sleepLast.end), sub: t('since', { t: clock(sleepLast.end) }) },
    ]);
  } else {
    $('#hero-label').textContent = '';
    $('#hero-time').textContent = '☾';
    $('#hero-sub').textContent = t('noData');
    setStrip(null);
  }

  // sleep tile
  const sleepTile = document.querySelector('[data-type=sleep]');
  sleepTile.classList.toggle('active', !!sleepRun);
  sleepTile.classList.toggle('awake', !sleepRun && !!sleepLast);
  setIcon('#sleep-icon', sleepRun ? 'sun' : 'moon');
  setIcon('#food-icon', running('nursing') ? 'nursing' : 'bottle');
  setIcon('#diaper-icon', 'diaper');
  for (const k of ['sleep', 'food', 'diaper']) document.querySelector(`[data-type=${k}]`).setAttribute('aria-label', t(k));
  $('#sleep-title').textContent = t('sleep');
  // same shape as the other tiles: big "how long", then what a tap does
  $('#sleep-time').textContent = sleepRun ? dur(now - sleepRun.start) : sleepLast ? ago(sleepLast.end) : '';
  setSub('#sleep-sub', sleepRun ? t('tapToWake') : t('tapToSleep'), sleepRun ? t('since', { t: clock(sleepRun.start) }) : sleepLast ? `${t('slept')} ${dur(sleepLast.end - sleepLast.start)}` : '');

  // food tile: latest of breast / formula / pumping
  const nRun = running('nursing');
  const food = [ofType('nursing')[0], ofType('bottle')[0], ofType('pump')[0]].filter(Boolean).sort((x, y) => y.start - x.start)[0];
  document.querySelector('[data-type=food]').classList.toggle('active', !!nRun);
  $('#food-title').textContent = nRun ? t('nursingNow') : t('food');
  // "how long ago" is the big number (that is what a parent asks at 3am); the clock time goes small underneath
  const mlToday = [...ofType('bottle'), ...ofType('pump')].filter((e) => e.start >= startOfToday()).reduce((a, e) => a + (e.ml || 0), 0);
  $('#food-time').textContent = nRun ? dur(now - nRun.start) : food ? ago(food.end ?? food.start) : '';
  if (nRun) setSub('#food-sub', sideName(nRun.side), t('since', { t: clock(nRun.start) }));
  else if (food) setSub('#food-sub', foodLabel(food), [clock(food.start), mlToday && mlToday !== food.ml ? t('mlToday', { v: vol(mlToday) }) : ''].filter(Boolean).join(' · '));
  else setSub('#food-sub', t('never'));

  const d = ofType('diaper')[0];
  const poo = ofType('diaper').find((e) => e.kind !== 'pee');
  $('#diaper-time').textContent = d ? ago(d.start) : '';
  if (d) setSub('#diaper-sub', t(d.kind), [clock(d.start), poo && poo !== d ? t('lastPoo', { t: ago(poo.start) }) : ''].filter(Boolean).join(' · '));
  else setSub('#diaper-sub', t('never'));

  $('#tile-screen').classList.toggle('hidden', !settings.screenTime);
  if (settings.screenTime) {
    const sc = ofType('screen')[0];
    $('#screen-time').textContent = sc ? clock(sc.start) : '';
    $('#screen-sub').textContent = sc ? t('screenToday', { m: mins(screenToday()) }) : t('never');
    $('#screen-count').textContent = ofType('screen').filter((e) => e.start >= startOfToday()).length || '';
  }
  for (const type of ['sleep', 'diaper']) $(`#${type}-count`).textContent = todayCount(type) || '';
  $('#food-count').textContent = todayCount('nursing') + todayCount('bottle') || '';
  $('#baby-name').textContent = settings.babyName || t('addName');
  $('#baby-name').classList.toggle('hidden', babies.length > 1);
  $('#baby-age').textContent = ageLabel(ageDays());
  renderAvatar($('#avatar'), events, t, undefined, settings.sex);
  renderNap();
  shifts.render(now);
  renderDayClock(now);
  renderDayPlan(now);
  renderSleepToday();
  renderDaily();
  renderRecent();
  const dim = settings.dimNight !== false && isNightNow(settings);
  document.body.classList.toggle('night', dim);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dim ? '#061b1f' : '#0c2f34');
}

// Home sky: sun or moon crossing the sky + rows with the next probable feed / nap / bedtime, from her own pattern.
const CLOCK_ICON = { feed: 'bottle', nap: 'moonDay', bed: 'moon', wake: 'moonDay' };
function renderDayClock(now) {
  const night = nightOf(settings), pat = withBedPlan(pattern(events, now, night), now), preds = upcoming(events, now, night, pat);
  const hasPlan = !!dayPlan({ events, now, night, pat, ageDays: ageDays() });
  const key = [hasPlan, Math.floor(now / 30000), events.length, preds.map((p) => p.kind + p.at).join(), night.from, night.to, pat.bedMin, pat.planned, pat.planWakeMin, !!openWaking(running('sleep'))].join('|');
  const box = $('#dayclock'); if (box.dataset.k === key) return; box.dataset.k = key;
  const sky = skySvg({ events, now, night, preds, icon });
  $('#dayclock-svg').innerHTML = sky.svg;
  // centre of the sky: where we are now, and what probably comes next (the plan card below lists the rest of the day)
  const run = running('sleep'), last = lastDone('sleep');
  const aw = wakingsOn() ? openWaking(run) : null; // awake in the middle of the night
  const state = aw ? `${t('awakeNightFor')} ${dur(now - aw.start)}` : run ? `${t('asleepFor')} ${dur(now - run.start)}` : last ? `${t('awakeFor')} ${dur(now - last.end)}` : '';
  const r5 = (ms) => Math.round(ms / 300000) * 300000; // predictions are estimates: shown rounded to 5 minutes with a ~
  const nxt = preds.slice(0, 1).map((p) => `<span class="sc-next k-${p.kind}${p.late ? ' late' : ''}"><b>${esc(t('dc_' + p.kind))}</b> ${esc(p.late ? t('dcNow') : t('dcIn', { d: '~' + dur(Math.max(r5(p.at - now), 300000)) }))}${p.late ? '' : ` · ~${clock(r5(p.at))}`}</span>`).join('');
  $('#sky-center').innerHTML = state || nxt ? `${state ? `<b class="sc-state">${esc(state)}</b>` : ''}${nxt}` : '';
  $('#dayclock-next').innerHTML = preds.length || hasPlan ? '' : `<span class="muted small">${esc(t('dcLearning'))}</span>`;
}

// "Plan de hoy": wake-up, naps so far, naps and bedtime still to come. Moves by itself with the last wake-up.
function renderDayPlan(now) {
  const night = nightOf(settings), pat = withBedPlan(pattern(events, now, night), now);
  const plan = dayPlan({ events, now, night, pat, ageDays: ageDays() });
  if (plan) plan.rows = plan.rows.filter((r) => r.kind !== 'wake'); // wake-up time is the first number of the day card
  const box = $('#dayplan'); box.classList.toggle('hidden', !plan || !plan.rows.length);
  if (plan) $('#nap').classList.add('hidden'); // same "next nap" is a row below
  if (!plan || !plan.rows.length) return;
  const key = plan.rows.map((r) => r.kind + r.n + r.state + r.start + (r.end || '') + (r.lo || '') + (r.hi || '')).join();
  if (box.dataset.k === key + getLang()) return; box.dataset.k = key + getLang();
  const ic = { wake: 'sun', nap: 'moonDay', bed: 'moon' };
  const name = (r) => (r.kind === 'wake' ? t('dpWoke') : r.kind === 'bed' ? t('dc_bed') : t('napN', { n: r.n }));
  const when = (r) => (r.state === 'done' && r.end ? `${clock(r.start)}–${clock(r.end)}` : r.state === 'now' ? t('dpSince', { t: clock(r.start) }) : r.late ? t('dcNow') : r.lo != null ? `${clock(r.lo)}–${clock(r.hi)}` : clock(r.start));
  $('#dayplan-list').innerHTML = plan.rows.map((r) => `<div class="dp-row ${r.state} k-${r.kind}${r.late ? ' late' : ''}"><span class="dp-ic">${r.state === 'done' && r.kind !== 'wake' ? icon('check', 18) : icon(ic[r.kind], 18)}</span><b>${esc(name(r))}</b><span class="dp-when">${esc(when(r))}</span></div>`).join('');
  $('#dayplan-foot').textContent = !plan.rows.some((r) => r.state === 'next') ? '' : t(plan.source === 'pattern' ? 'dpFootPattern' : 'dpFootAge');
}
// Inside the sleep tile: sleep so far today (big) and, next to it, the naps' share.
function renderSleepToday() {
  const s = sleepToday(events, Date.now(), nightOf(settings));
  renderWaking(running('sleep'));
  const woke = morningWake(ofType('sleep'), nightOf(settings), Date.now());
  const el = $('#sleeptoday'); el.classList.toggle('hidden', !s.totalMs && !woke);
  const chip = (cls, v, l) => `<span class="ss ${cls}"><b>${esc(v)}</b><small>${esc(l)}</small></span>`;
  el.innerHTML = (woke ? chip('ss-woke', clock(woke), t('dpWoke')) : '') + (s.totalMs ? chip('ss-total', dur(s.totalMs), t('stTotal')) + chip('ss-naps', dur(s.napMs), t('stNaps') + (s.napCount ? ` (${s.napCount})` : '')) : '');
}
// Last few entries of today on Home, so the day reads as a short feed.
function renderRecent() {
  const t0 = startOfToday();
  const list = events.filter((e) => e.start >= t0 && e.type !== 'daily').slice(0, 5);
  $('#recent').classList.toggle('hidden', !list.length);
  const nameOf = nameFn();
  $('#recent-list').innerHTML = list.map((e) => `<div class="feed-row"><span class="feed-ic ${e.type}" title="${esc(t(e.type))}">${icon(e.type === 'sleep' ? (sleepIcon(e) === '🌙' ? 'moon' : 'moonDay') : e.type === 'waking' ? 'moon' : e.type, 20)}</span><span class="feed-main"><b>${esc(nameOf(e))}</b><small>${esc(detail(e))}</small></span><span class="feed-time">${clock(e.start)}</span></div>`).join('');
}

// ---------- daily routine (shared checklist that resets every day) ----------
const dailyItems = () => (Array.isArray(settings.dailyItems) ? settings.dailyItems : []);
const dailyToday = (item) => ofType('daily').find((e) => e.item === item && e.start >= startOfToday());
function renderDaily() {
  const items = dailyItems();
  $('#daily').classList.toggle('hidden', !items.length);
  $('#daily-list').innerHTML = items.map((it, i) => {
    const d = dailyToday(it);
    return `<button class="chip ${d ? 'done' : ''}" data-i="${i}">${d ? '✓ ' : '○ '}${esc(it)}${d ? `<small>${clock(d.start)}${d.by ? ' · ' + esc(d.by) : ''}</small>` : ''}</button>`;
  }).join('');
}
$('#daily-list').onclick = (ev) => {
  const b = ev.target.closest('.chip'); if (!b) return;
  const item = dailyItems()[+b.dataset.i]; if (!item) return;
  const d = dailyToday(item);
  if (d) act(() => delU(d), t('dailyUndone', { x: item }));
  else act(() => addU({ type: 'daily', item, start: Date.now(), end: Date.now() }), t('dailyDone', { x: item }));
};
function renderDailyItems() {
  $('#daily-items').innerHTML = dailyItems().map((it, i) => `<div class="item-row"><span>${esc(it)}</span><button data-rm="${i}" aria-label="x">✕</button></div>`).join('');
}
$('#daily-items').onclick = (ev) => {
  const b = ev.target.closest('[data-rm]'); if (!b) return;
  store.saveSettings({ dailyItems: dailyItems().filter((_, i) => i !== +b.dataset.rm) });
};
$('#daily-add').onclick = () => {
  const v = $('#daily-new').value.trim(); if (!v) return;
  if (!dailyItems().includes(v)) store.saveSettings({ dailyItems: [...dailyItems(), v] });
  $('#daily-new').value = '';
};
$('#set-screen').onchange = (e) => { store.saveSettings({ screenTime: e.target.checked }); };
$('#set-dim').onchange = (e) => { store.saveSettings({ dimNight: e.target.checked }); };


// ---------- history ----------
const ICON = { daily: '✓', waking: '🌙', sleep: '☾', wake: '☀', nursing: '♡', pump: '💧', bottle: '🍼', diaper: '◌', screen: '📱' };
let filter = 'all', noMore = false;
const FOOD = ['nursing', 'bottle', 'pump'];
if (!['all', 'sleep', 'wake', 'food', 'diaper'].includes(filter)) filter = 'all';
const types = () => ['sleep', ...(wakingsOn() ? ['waking'] : []), 'nursing', 'pump', 'bottle', 'diaper', ...(settings.screenTime ? ['screen'] : [])];
const mins = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + ' min' : ''}`.trim() : `${m} min`);
const screenToday = () => ofType('screen').filter((e) => e.start >= startOfToday()).reduce((a, e) => a + (e.mins || 0), 0);
const foodLabel = (e) => (e.type === 'nursing' ? `${t('nursing')} · ${e.end ? dur(e.end - e.start) : t('running')}` : `${t(e.type)} · ${vol(e.ml)}`);
const sideLabel = (s) => (s === 'both' ? t('bothSides') : sideName(s));
// Night sleep gets a moon, daytime sleep a cloud-sun (the plain sun is already "awake").
function sleepIcon(e) {
  const end = e.end ?? Date.now();
  return nightOverlap(e.start, end, nightOf(settings)) * 2 >= end - e.start ? '🌙' : '🌤️';
}
function detail(e) {
  if (e.type === 'daily') return t('daily');
  if (e.type === 'waking') return e.calm && CALMS.includes(e.calm) ? t('calm_' + e.calm) : t('calm_none');
  if (e.type === 'sleep' || e.type === 'wake') return (e.end ? dur(e.end - e.start) : `${t('running')} · ${dur(Date.now() - e.start)}`) + (e.how && HOWS.includes(e.how) ? ` · ${t('how_' + e.how)}` : '');
  if (e.type === 'nursing') return `${sideName(e.side)} · ${e.end ? dur(e.end - e.start) : t('running')}`;
  if (e.type === 'pump') return vol(e.ml);
  if (e.type === 'bottle') return vol(e.ml);
  if (e.type === 'screen') return mins(e.mins || 0);
  return t(e.kind);
}
function dayLabel(ts) {
  const t0 = startOfToday();
  if (ts >= t0) return t('today');
  if (ts >= t0 - DAY) return t('yesterday');
  return new Date(ts).toLocaleDateString(getLang(), { weekday: 'long', day: 'numeric', month: 'short' });
}
// "Siesta 2" / "Noche" for a sleep, "Vigilia 3" for an awake window; plain type name for everything else.
function nameFn() {
  const labels = sleepLabels(ofType('sleep'), nightOf(settings));
  return (e) => {
    if (e.type === 'daily') return e.item;
    if (e.type === 'sleep') { const l = labels.get(e.id); return l ? (l.kind === 'night' ? t('nightSleep') : t('napN', { n: l.n })) : t('sleep'); }
    if (e.type === 'waking') return t('waking');
    if (e.type === 'wake') return t('wakeN', { n: windowNumber(labels.get(String(e.id).replace(/^wake-/, ''))) });
    return t(e.type);
  };
}
function renderHistory() {
  const list = $('#history-list');
  $('#filters').innerHTML = ['all', 'sleep', 'wake', 'food', 'diaper', ...(settings.screenTime ? ['screen'] : [])]
    .map((f) => `<button data-f="${f}" class="${f === filter ? 'on' : ''}">${f === 'all' ? t('all') : (f === 'food' ? '🍼' : ICON[f]) + ' ' + t(f)}</button>`).join('');
  const all = [...loaded(), ...wakeWindows()].sort((a, b) => b.start - a.start);
  const shown = filter === 'all' ? all : all.filter((e) => (filter === 'food' ? FOOD.includes(e.type) : filter === 'sleep' ? e.type === 'sleep' || e.type === 'waking' : e.type === filter));
  if (!shown.length) { list.innerHTML = `<p class="muted">${t('empty')}</p>`; return; }
  let html = '', lastDay = '';
  const nameOf = nameFn();
  for (const e of shown.slice(0, 300)) {
    const day = dayLabel(e.start);
    if (day !== lastDay) { html += `<h3>${esc(day)}</h3>`; lastDay = day; }
    const time = clock(e.start) + (e.end && e.type !== 'bottle' && e.type !== 'pump' && e.type !== 'diaper' && e.type !== 'screen' && e.type !== 'waking' ? `–${clock(e.end)}` : '');
    html += `<button class="row ${e.type === 'wake' ? 'wake' : ''}" data-id="${esc(e.id)}">
      <span class="row-icon">${e.type === 'sleep' ? sleepIcon(e) : ICON[e.type]}</span>
      <span class="row-main"><b>${esc(nameOf(e))}</b><small>${esc(detail(e))}${e.by ? ' · ' + esc(t('by', { n: e.by })) : ''}</small></span>
      <span class="row-time">${esc(time)}</span></button>`;
  }
  list.innerHTML = html + `<button class="ghost btn-link" id="btn-more">${t(noMore ? 'noMore' : 'loadMore')}</button>`;
}
$('#history-list').addEventListener('click', async (ev) => {
  if (!ev.target.closest('#btn-more') || noMore) return;
  const oldest = loaded().reduce((m, e) => Math.min(m, e.start), Date.now());
  const more = await store.eventsBefore(oldest);
  if (more.length < 100) noMore = true;
  older = older.concat(more); renderHistory();
});

function pushWidget() {
  if (!native.isNative()) return;
  const sl = running('sleep') || lastDone('sleep');
  const food = [ofType('nursing')[0], ofType('bottle')[0], ofType('pump')[0]].filter(Boolean).sort((x, y) => y.start - x.start)[0];
  native.updateWidget({ name: settings.babyName || '', sleeping: !!running('sleep'), sleepAt: sl ? (running('sleep') ? sl.start : sl.end) : 0, food: food?.start || 0, diaper: ofType('diaper')[0]?.start || 0 });
}
function render() {
  scheduleAlerts(); renderHome(); pushWidget();
  if (!$('#view-history').classList.contains('hidden')) renderHistory();
  if (!$('#view-summary').classList.contains('hidden')) renderSummary();
  $('#nav-health').classList.toggle('hidden', !healthOn());
  if (!$('#view-health').classList.contains('hidden')) health.render();
  rewardsTick();
}

// ---------- summary ----------
let period = 'week';
const hm = (ms) => (ms == null ? '–' : dur(ms));
const num = (v, d = 1) => (v == null ? '–' : (Math.round(v * 10 ** d) / 10 ** d).toLocaleString(getLang()));
// Neutral change marker: no good/bad colours, since "more" isn't always better.
function delta(cur, prev) {
  if (cur == null || prev == null || prev === 0) return '';
  const p = Math.round(((cur - prev) / prev) * 100);
  if (Math.abs(p) < 3) return `<small class="d">${t('same')}</small>`;
  return `<small class="d">${p > 0 ? '▲' : '▼'} ${Math.abs(p)}%</small>`;
}
// Rows: [label, value text, delta html]
function summaryRows(c, p) {
  const pv = (f) => (p ? f(p) : null);
  const rows = {
    sleep: [
      [t('sleepPerDay'), hm(c.sleep.perDayMs), delta(c.sleep.perDayMs, pv((x) => x.sleep.perDayMs))],
      [t('nightDay'), `${hm(c.sleep.nightPerDayMs)} · ${hm(c.sleep.dayPerDayMs)}`, delta(c.sleep.nightPerDayMs, pv((x) => x.sleep.nightPerDayMs))],
      [t('longestSleep'), hm(c.sleep.longestMs), ''],
      [t('napsPerDay'), `${num(c.sleep.napsPerDay)} · ${hm(c.sleep.avgNapMs)}`, delta(c.sleep.napsPerDay, pv((x) => x.sleep.napsPerDay))],
      [t('avgWake'), c.wake.count ? hm(c.wake.avgMs) : '–', delta(c.wake.avgMs, pv((x) => x.wake.avgMs))],
    ],
    bottle: [
      [t('mlPerDay'), vol(c.bottle.perDayMl), delta(c.bottle.perDayMl, pv((x) => x.bottle.perDayMl))],
      [t('bottlesPerDay'), `${num(c.bottle.perDayCount)} · ${c.bottle.avgMl ? vol(c.bottle.avgMl) : '–'}`, delta(c.bottle.perDayCount, pv((x) => x.bottle.perDayCount))],
      [t('gapBetween'), hm(c.bottle.avgGapMs), ''],
    ],
    nursing: [
      [t('nursingPerDay'), `${num(c.nursing.perDayCount)} · ${hm(c.nursing.perDayMs)}`, delta(c.nursing.perDayCount, pv((x) => x.nursing.perDayCount))],
    ],
    pump: [
      [t('pumpMlPerDay'), vol(c.pump.perDayMl), delta(c.pump.perDayMl, pv((x) => x.pump.perDayMl))],
      [t('pumpPerDay'), `${num(c.pump.perDayCount)} · ${c.pump.avgMl ? vol(c.pump.avgMl) : '–'}`, delta(c.pump.perDayCount, pv((x) => x.pump.perDayCount))],
    ],
    diaper: [
      [t('diapersPerDay'), num(c.diaper.perDay), delta(c.diaper.perDay, pv((x) => x.diaper.perDay))],
      [t('peePerDay'), num(c.diaper.peePerDay), delta(c.diaper.peePerDay, pv((x) => x.diaper.peePerDay))],
      [t('pooPerDay'), num(c.diaper.pooPerDay), delta(c.diaper.pooPerDay, pv((x) => x.diaper.pooPerDay))],
    ],
  };
  if (!c.pump.count) delete rows.pump;
  if (!c.nursing.count) delete rows.nursing;
  return rows;
}

// Plain-language reading of the week. Only what the numbers show: no diagnoses, and nothing when there is too little data.
function insights(cur, prev, series) {
  if (!cur || cur.days < 3) return [];
  const out = [];
  const chg = (a, b) => (a == null || b == null || b === 0 ? null : (a - b) / b);
  const pct = (c) => Math.round(Math.abs(c) * 100);
  const comp = prev && prev.days >= 5;
  // sleep
  const sl = cur.sleep.perDayMs;
  if (sl > 0) {
    out.push(['💤', t('inSleep', { h: hm(sl) })]);
    const ad = ageDays();
    if (ad != null) { const [, lo, hi] = sleepRef(ad); const h = sl / HOUR; out.push(['', t(h < lo ? 'inSleepBelow' : h > hi ? 'inSleepAbove' : 'inSleepIn', { lo, hi })]); }
    const c = comp ? chg(sl, prev.sleep.perDayMs) : null;
    if (c != null && Math.abs(c) >= 0.1) out.push(['', t(c > 0 ? 'inSleepUp' : 'inSleepDown', { p: pct(c) })]);
    if (cur.sleep.nightPerDayMs > 0) out.push(['', t('inNightDay', { n: hm(cur.sleep.nightPerDayMs), d: hm(cur.sleep.dayPerDayMs) })]);
    const cn = comp ? chg(cur.sleep.nightPerDayMs, prev.sleep.nightPerDayMs) : null;
    if (cn != null && Math.abs(cn) >= 0.1) out.push(['', t(cn > 0 ? 'inNightUp' : 'inNightDown', { p: pct(cn) })]);
    if (cur.sleep.longestMs) out.push(['', t('inLongest', { t: hm(cur.sleep.longestMs) })]);
    if (series) { const best = [...series].sort((a, b) => b.sleep - a.sleep)[0]; if (best && best.sleep > 0) out.push(['', t('inBestDay', { d: new Date(best.from).toLocaleDateString(getLang(), { weekday: 'long' }), h: hm(best.sleep) })]); }
  }
  if (cur.wake.count >= 3) {
    const c = comp ? chg(cur.wake.avgMs, prev.wake.avgMs) : null;
    out.push(['☀️', t('inWake', { t: hm(cur.wake.avgMs) }) + (c != null && Math.abs(c) >= 0.15 ? ' ' + t(c > 0 ? 'inWakeUp' : 'inWakeDown', { p: pct(c) }) : '')]);
  }
  // bottle
  if (cur.bottle.count >= 3) {
    const c = comp ? chg(cur.bottle.perDayMl, prev.bottle.perDayMl) : null;
    out.push(['🍼', t('inBottle', { ml: vol(cur.bottle.perDayMl), n: num(cur.bottle.perDayCount), avg: vol(cur.bottle.avgMl) }) + (c != null && Math.abs(c) >= 0.1 ? ' ' + t(c > 0 ? 'inBottleUp' : 'inBottleDown', { p: pct(c) }) : '')]);
    if (cur.bottle.avgGapMs) out.push(['', t('inGap', { t: hm(cur.bottle.avgGapMs) })]);
  }
  if (cur.pump.count >= 2) out.push(['💧', t('inPump', { ml: vol(cur.pump.perDayMl), n: num(cur.pump.perDayCount), avg: vol(cur.pump.avgMl) })]);
  // diapers
  if (cur.diaper.count >= 3) {
    out.push(['◌', t('inDiaper', { n: num(cur.diaper.perDay), pee: num(cur.diaper.peePerDay), poo: num(cur.diaper.pooPerDay) })]);
    const c = comp ? chg(cur.diaper.peePerDay, prev.diaper.peePerDay) : null;
    if (c != null && c <= -0.3 && prev.diaper.peePerDay >= 4) out.push(['', t('inPeeLess')]);
    if (cur.diaper.pooPerDay === 0 && cur.days >= 5) out.push(['', t('inNoPoo')]);
  }
  if (comp && out.length) {
    const keys = [chg(sl, prev.sleep.perDayMs), chg(cur.bottle.perDayMl, prev.bottle.perDayMl), chg(cur.diaper.perDay, prev.diaper.perDay)].filter((x) => x != null);
    if (keys.length >= 2 && keys.every((x) => Math.abs(x) < 0.07)) out.unshift(['✨', t('inStable')]);
  }
  if (cur.days < 7) out.push(['', t('inFewDays', { n: cur.days })]);
  return out;
}
// Bar label for day i of a series: a weekday letter for a week, the day number every 5th bar for a month (and no value on top: too narrow).
const barLabel = (series, s, i) => (series.length > 7 ? (i % 5 === 0 || i === series.length - 1 ? new Date(s.from).getDate() : '') : new Date(s.from).toLocaleDateString(getLang(), { weekday: 'narrow' }));
const barsCls = (series) => `bars${series.length > 7 ? ' long' : ''}" style="grid-template-columns:repeat(${series.length},1fr)`;
function bars(series, key, fmt) {
  const max = Math.max(1, ...series.map((s) => s[key]));
  const long = series.length > 7;
  return `<div class="${barsCls(series)}">${series.map((s, i) => `<div class="bar"><i style="height:${Math.round((s[key] / max) * 62)}%"></i><b>${long ? '' : fmt(s[key])}</b><small>${barLabel(series, s, i)}</small></div>`).join('')}</div>`;
}
// One 24h strip: sleep as blocks, feeds as gold dots (top), diapers as small dots (bottom).
function dayStrip(day) {
  const end = addDaysTs(day, 1), now = Date.now();
  const pct = (ts) => Math.max(0, Math.min(100, ((ts - day) / (end - day)) * 100));
  let h = '';
  for (const e of events) {
    if (e.type === 'sleep') {
      const s = Math.max(e.start, day), f = Math.min(e.end ?? now, end);
      if (f > s) h += `<i class="sl" style="left:${pct(s)}%;width:${Math.max(0.6, pct(f) - pct(s))}%"></i>`;
    } else if (e.start >= day && e.start < end) {
      if (e.type === 'nursing' || e.type === 'bottle' || e.type === 'pump') h += `<i class="f ${e.type === 'pump' ? 'p' : ''}" style="left:${pct(e.start)}%"></i>`;
      else if (e.type === 'diaper') h += `<i class="d" style="left:${pct(e.start)}%"></i>`;
    }
  }
  if (now >= day && now < end) h += `<i class="now" style="left:${pct(now)}%"></i>`;
  return `<div class="tl">${h}</div>`;
}
const addDaysTs = (ts, n) => { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); };
// "Su patrón": typical values from her own log, next to the age reference. Shows a "still learning" note until there is enough data.
function patternCard() {
  const p = pattern(events, Date.now(), nightOf(settings));
  const hhmm = (m) => clock(new Date(2000, 0, 1, Math.floor(m / 60), m % 60).getTime());
  if (!p.ready) return `<section class="card"><h3>🌱 ${t('patTitle')}</h3><p class="muted">${esc(t('patLearning', { n: p.cycles, m: p.needed }))}</p></section>`;
  const r = wakeRange();
  const tile = (cls, label, value) => `<div class="pat-tile ${cls}"><small>${esc(label)}</small><b>${esc(value)}</b></div>`;
  // Awake time: the typical value as a dot on a bar, with the age reference range shaded behind it.
  let wake = `<div class="pat-hero"><small>${esc(t('patWake'))}</small><b>${esc(hm(p.wakeMs))}</b>`;
  if (r) {
    const lo = r.min * 0.5, hi = r.max * 1.5, pos = (v) => Math.max(2, Math.min(98, ((v - lo) / (hi - lo)) * 100));
    wake += `<div class="pat-range" role="img" aria-label="${esc(t('patWakeRef', { a: dur(r.min), b: dur(r.max) }))}"><i class="zone" style="left:${pos(r.min)}%;width:${pos(r.max) - pos(r.min)}%"></i><i class="dot" style="left:${pos(p.wakeMs)}%"></i></div>
      <span class="pat-ref">${esc(t('patWakeRef', { a: dur(r.min), b: dur(r.max) }))}</span>`;
  }
  wake += '</div>';
  const sleep = [p.napMin != null && tile('sleep', t('patNap'), hhmm(p.napMin)), p.bedMin != null && tile('sleep', t('patBed'), hhmm(p.bedMin))].filter(Boolean);
  const food = p.bottles ? [p.bottles.ml && tile('food', t('patBottleMl'), vol(p.bottles.ml)), tile('food', t('patBottlesDay'), num(p.bottles.perDay)), tile('food', t('patFirstFeed'), hhmm(p.bottles.firstMin))].filter(Boolean) : [];
  const dia = p.diapers ? [tile('diaper', t('patDiapers'), num(p.diapers.perDay))] : [];
  return `<section class="card pat"><h3>🌱 ${t('patTitle')}</h3>${wake}<div class="pat-grid">${[...sleep, ...food, ...dia].join('')}</div><p class="muted small">${esc(t('patNote'))}</p></section>`;
}
// "What we learned about her": a few sentences from her own log, with the days each one rests on. Hidden until there is data.
function learnedCard() {
  const rows = learned(events, Date.now(), nightOf(settings));
  if (!rows.length) return '';
  const txt = (r) => t('learn' + r.key[0].toUpperCase() + r.key.slice(1), { d: r.ms != null ? dur(r.ms) : '', a: r.a != null ? dur(r.a) : '', b: r.b != null ? dur(r.b) : '' });
  const name = settings.babyName;
  return `<section class="card ins learn"><h3>🧠 ${esc(name ? t('learnTitle', { n: name }) : t('learnTitleNoName'))}</h3>${rows.map((r) => `<p>${esc(txt(r))} <small class="muted">${esc(t('learnDays', { n: r.days }))}</small></p>`).join('')}<p class="muted small">${esc(t('learnNote'))}</p></section>`;
}
function rhythmCard() {
  const today = startOfToday();
  const axis = `<div class="tl-axis"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div>`;
  const legend = `<p class="legend"><span><i style="background:var(--sleep)"></i>${t('sleep')}</span><span><i style="background:var(--food);border-radius:50%"></i>${t('food')}</span><span><i style="background:var(--diaper);border-radius:50%"></i>${t('diaper')}</span></p>`;
  if (period === 'month') return '';
  if (period === 'day') return `<section class="card"><h3>🕒 ${t('rhythmTitle')}</h3>${dayStrip(today)}${axis}${legend}</section>`;
  const rows = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDaysTs(today, -i);
    rows.push(`<div class="tl-row"><span>${new Date(d).toLocaleDateString(getLang(), { weekday: 'short' })}</span>${dayStrip(d)}</div>`);
  }
  return `<section class="card"><h3>🕒 ${t('rhythmWeek')}</h3>${rows.join('')}<div class="tl-row"><span></span>${axis}</div>${legend}</section>`;
}
function nightBars(series) {
  const max = Math.max(1, ...series.map((s) => s.sleep));
  const long = series.length > 7;
  return `<div class="${barsCls(series)}">${series.map((s, i) => `<div class="bar"><b>${s.sleep && !long ? num(s.sleep / HOUR) + 'h' : ''}</b><i class="day" style="height:${Math.round((s.day / max) * 62)}%"></i><i class="night" style="height:${Math.round((s.night / max) * 62)}%"></i><small>${barLabel(series, s, i)}</small></div>`).join('')}</div>`
    + `<p class="legend"><span><i style="background:var(--sleep-deep)"></i>${t('nightLabel')}</span><span><i style="background:var(--sleep)"></i>${t('dayLabel2')}</span></p>`;
}

// ---- day by day (week view): table of the last 7 days; tap one or two days to see them side by side ----
let cmpDays = [];
function dayDetailRows(c) {
  const k = c.days, n = (v) => num(v, k > 1 ? 1 : 0);
  return [
    [t('sleep'), c.sleep.totalMs / k, hm],
    [t('nightLabel'), c.sleep.nightPerDayMs, hm],
    [t('dayLabel2'), c.sleep.dayPerDayMs, hm],
    [t('napCount'), c.sleep.count / k, n],
    [t('longestSleep'), c.sleep.longestMs, hm],
    [t('feedsLabel'), (c.nursing.count + c.bottle.count + c.pump.count) / k, n],
    [t('bottle'), c.bottle.ml / k, (v) => (v ? vol(v) : '–')],
    [t('nursing'), c.nursing.perDayMs, hm],
    [t('diaper'), c.diaper.count / k, n],
    [t('wetLabel'), c.diaper.peePerDay, n],
    [t('pooLabel'), c.diaper.pooPerDay, n],
  ];
}
function byDayCard() {
  const now = Date.now(), today = startOfToday(), night = nightOf(settings);
  const days = [];
  for (let i = 6; i >= 0; i--) { const d = addDaysTs(today, -i); days.push({ d, c: periodStats(events, d, addDaysTs(d, 1), now, night) }); }
  const valid = days.filter((x) => x.c);
  if (!valid.length) return '';
  const label = (d) => new Date(d).toLocaleDateString(getLang(), { weekday: 'short', day: 'numeric' });
  const cols = [
    ['☾', (c) => c.sleep.totalMs, (v) => (v ? num(v / HOUR) + 'h' : '–')],
    ['♡', (c) => c.nursing.count + c.bottle.count + c.pump.count, (v) => num(v, 0)],
    ['🍼', (c) => c.bottle.ml, (v) => (v ? vnum(v) : '–')],
    ['◌', (c) => c.diaper.count, (v) => num(v, 0)],
  ];
  const max = cols.map(([, f]) => Math.max(1, ...valid.map((x) => f(x.c))));
  const head = `<div class="dd-row dd-head"><span></span>${cols.map(([i]) => `<b>${i}</b>`).join('')}</div>`;
  const rows = days.map(({ d, c }) => `<button class="dd-row${cmpDays.includes(d) ? ' sel' : ''}" data-day="${d}"${c ? '' : ' disabled'}><span>${esc(label(d))}</span>${cols.map(([, f, fmt], k) => (c ? `<b style="--p:${Math.round((f(c) / max[k]) * 100)}%">${fmt(f(c))}</b>` : '<b>–</b>')).join('')}</button>`).join('');
  let detail = '';
  cmpDays = cmpDays.filter((d) => days.some((x) => x.d === d && x.c)); // drop days that left the window
  const sel = [...cmpDays].sort((a, b) => a - b);
  if (sel.length) {
    const stats = sel.map((d) => days.find((x) => x.d === d).c);
    const ref = sel.length === 1 ? periodStats(events, addDaysTs(today, -6), addDaysTs(today, 1), now, night) : null;
    const A = dayDetailRows(stats[0]), B = stats[1] ? dayDetailRows(stats[1]) : null, R = ref ? dayDetailRows(ref) : null;
    const cell = (r) => `<b>${esc(r[2](r[1]))}</b>`;
    const lines = A.map((r, i) => {
      if (r[0] === t('nursing') && !(A[i][1] || (B && B[i][1]) || (R && R[i][1]))) return '';
      const other = B ? cell(B[i]) : `<b class="avg">${esc(R[i][2](R[i][1]))}</b>`;
      return `<div class="dd-cmp"><span>${esc(r[0])}</span>${cell(r)}${other}</div>`;
    }).join('');
    detail = `<div class="dd-detail"><div class="dd-cmp dd-head"><span></span><b>${esc(label(sel[0]))}</b>${sel[1] ? `<b>${esc(label(sel[1]))}</b>` : `<b>${t('weekAvgShort')}</b>`}</div>${lines}</div>`;
  }
  return `<section class="card"><h3>📅 ${t('byDayTitle')}</h3>${head}${rows}<p class="muted small">${t('byDayHint')}</p>${detail}</section>`;
}
$('#summary-body').addEventListener('click', (e) => {
  const b = e.target.closest('.dd-row[data-day]'); if (!b) return;
  const d = +b.dataset.day;
  cmpDays = cmpDays.includes(d) ? cmpDays.filter((x) => x !== d) : [...cmpDays, d].slice(-2);
  renderSummary();
});
function renderSummary() {
  document.querySelectorAll('#period button').forEach((b) => b.classList.toggle('on', b.dataset.p === period));
  const { cur, prev, series } = summary(events, period, Date.now(), nightOf(settings));
  const body = $('#summary-body');
  if (!cur) { body.innerHTML = `<p class="muted">${t('summaryEmpty')}</p>`; return; }
  const rows = summaryRows(cur, prev);
  const card = (icon, title, list, extra = '') => `<section class="card"><h3>${icon} ${esc(title)}</h3>${list.map(([l, v, d]) => `<div class="stat"><span>${esc(l)}</span><b>${esc(v)}</b>${d || '<small></small>'}</div>`).join('')}${extra}</section>`;
  const full = period === 'month' ? 30 : 7;
  const note = period !== 'day'
    ? `<p class="muted small center">${cur.days < full ? t(cur.days === 1 ? 'daysSoFarOne' : 'daysSoFar', { n: cur.days }) + ' · ' : ''}${prev ? t(period === 'month' ? 'vsPrevMonth' : 'vsPrev') : t(period === 'month' ? 'noPrevMonth' : 'noPrev')}</p>`
    : `<p class="muted small center">${t('todaySoFar', { t: clock(Date.now()) })}</p>`;
  const ins = period === 'week' ? insights(cur, prev, series) : [];
  const insCard = ins.length ? `<section class="card ins"><h3>✨ ${t('insTitle')}</h3>${ins.map(([i, x]) => `<p>${i ? `<span>${i}</span>` : ''}${esc(x)}</p>`).join('')}</section>` : '';
  body.innerHTML = note + (period !== 'month' ? shifts.quiltCard() : '') + trendCards(cur, prev) + (period === 'week' ? patternCard() + learnedCard() : '') + rhythmCard() + (period === 'week' ? byDayCard() : '') + (period !== 'day' ? lastNapCard() + dayNightCard() : '') + insCard
    + card('☾', t('sleep'), rows.sleep.filter((_, i) => i !== 1 && i !== 2), series ? `<p class="chart-t">${t('nightByDay')}</p>${nightBars(series)}` : '')
    + (cur.bottle.count || !(cur.nursing.count || cur.pump.count) ? card('🍼', t('bottle'), rows.bottle, series ? `<p class="chart-t">${t('mlByDay', { u: unit })}</p>${bars(series, 'ml', (v) => (v ? vnum(v) : ''))}` : '') : '')
    + (series && (cur.nursing.count || cur.bottle.count) ? `<section class="card"><h3>♡ ${t('feedsByDay')}</h3>${bars(series, 'feeds', (v) => (v ? num(v, 0) : ''))}</section>` : '')
    + (rows.nursing ? card('♡', t('nursing'), rows.nursing) : '')
    + (rows.pump ? card('💧', t('pump'), rows.pump) : '')
    + card('◌', t('diaper'), rows.diaper, series ? `<p class="chart-t">${t('diapersByDay')}</p>${bars(series, 'diapers', (v) => (v ? num(v, 0) : ''))}` : '')
    + screenCard()
    + `<p class="muted small center">${t('notMedical')}</p>`;
}
// "Last nap of the day": when it ended, how long it was and when she fell asleep that night. Her own data, not a rule.
function lastNapCard() {
  const rows = lastNapsByDay(events, Date.now(), nightOf(settings), period === 'month' ? 14 : 7);
  if (rows.length < 2) return '';
  return `<section class="card"><h3>😴 ${esc(t('lnTitle'))}</h3>${rows.map((r) => `<div class="stat"><span>${esc(new Date(r.day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' }))}</span><b>${esc(t('lnRow', { a: clock(r.end), d: dur(r.ms) }))}</b><small>${esc(r.bed ? t('lnBed', { b: clock(r.bed) }) : t('lnNoBed'))}</small></div>`).join('')}<p class="muted small">${esc(t('lnNote'))}</p></section>`;
}
// "Day and night": naps of each day next to the night that followed. Her own numbers side by side, no cause is claimed.
function dayNightCard() {
  if (!events.some((e) => e.type === 'sleep')) return '';
  const rows = dayVsNight(events, Date.now(), nightOf(settings), period === 'month' ? 14 : 7);
  const head = `<h3>🌙 ${esc(t('dnTitle'))}</h3>`;
  if (rows.length < 3) return `<section class="card">${head}<p class="muted">${esc(t('dnFew', { n: 3 - rows.length }))}</p></section>`;
  const mn = Math.max(...rows.map((r) => r.napMs)), ml = Math.max(...rows.map((r) => r.longestMs));
  const avg = (a, f) => a.reduce((x, r) => x + f(r), 0) / a.length;
  const byNap = [...rows].sort((x, y) => x.napMs - y.napMs), k = Math.floor(rows.length / 2), less = byNap.slice(0, k), more = byNap.slice(-k); // lower and upper half by nap time
  const grp = (label, g) => `<div class="dn-g"><span>${esc(label)}</span><b>${esc(t('dnGroup', { l: dur(avg(g, (r) => r.longestMs)), w: num(avg(g, (r) => r.wakeups)) }))}</b></div>`;
  const summ = k >= 3 && avg(more, (r) => r.napMs) - avg(less, (r) => r.napMs) >= 20 * MIN ? `<div class="dn-sum">${grp(t('dnMore'), more)}${grp(t('dnLess'), less)}</div>` : '';
  const line = (r) => `<div class="dn-row"><span>${esc(new Date(r.day).toLocaleDateString(getLang(), { weekday: 'short', day: 'numeric' }))}</span><b style="--p:${Math.round((r.napMs / mn) * 100)}%">${esc(dur(r.napMs))}</b><b style="--p:${Math.round((r.longestMs / ml) * 100)}%">${esc(dur(r.longestMs))}</b><b>${num(r.wakeups, 0)}</b></div>`;
  return `<section class="card">${head}${summ}<div class="dn-row dn-head"><span></span><b>😴 ${esc(t('dnNaps'))}</b><b>🛌 ${esc(t('dnLongest'))}</b><b>⏰ ${esc(t('dnWakes'))}</b></div>${rows.map(line).join('')}<p class="muted small">${esc(t('dnNote'))}</p></section>`;
}
// Small "top trends" tiles: the baby's sleep numbers at a glance, with the change vs the previous week.
function trendCards(c, p) {
  const pv = (f) => (p ? f(p) : null);
  const tiles = [
    ['☾', t('tSleep'), hm(c.sleep.perDayMs), delta(c.sleep.perDayMs, pv((x) => x.sleep.perDayMs))],
    ['🌙', t('tNight'), hm(c.sleep.nightPerDayMs), delta(c.sleep.nightPerDayMs, pv((x) => x.sleep.nightPerDayMs))],
    ['🌤️', t('tDay'), hm(c.sleep.dayPerDayMs), delta(c.sleep.dayPerDayMs, pv((x) => x.sleep.dayPerDayMs))],
    ['😴', t('tNap'), c.sleep.avgNapMs == null ? '–' : hm(c.sleep.avgNapMs), delta(c.sleep.avgNapMs, pv((x) => x.sleep.avgNapMs))],
    ['⏰', t('tWakeups'), num(c.sleep.wakeupsPerDay), delta(c.sleep.wakeupsPerDay, pv((x) => x.sleep.wakeupsPerDay))],
    ['🛌', t('tLongest'), hm(c.sleep.longestMs), ''],
  ];
  return `<section class="trends"><h3>${t('tTitle')}</h3><div class="tgrid">${tiles.map(([i, l, v, d]) => `<div class="tcard"><span class="ti">${i}</span><b>${esc(v)}</b><small>${esc(l)}</small>${d || ''}</div>`).join('')}</div></section>`;
}
function screenCard() {
  if (!settings.screenTime) return '';
  const days = period === 'week' ? 7 : 1, from = startOfToday() - (days - 1) * DAY;
  const total = ofType('screen').filter((e) => e.start >= from).reduce((a, e) => a + (e.mins || 0), 0);
  const label = period === 'week' ? t('screenAvg', { m: '' }).replace(/[:\s]*$/, '') : t('screenToday', { m: '' }).trim();
  return `<section class="card"><h3>📱 ${esc(t('screen'))}</h3><div class="stat"><span>${esc(label)}</span><b>${esc(mins(Math.round(total / days)))}</b><small></small></div></section>`;
}
function summaryText() {
  const { cur, prev } = summary(events, period, Date.now(), nightOf(settings));
  if (!cur) return '';
  const rows = summaryRows(cur, prev);
  const name = settings.babyName || t('appName');
  const head = `${name}${ageDays() != null ? ' (' + ageLabel(ageDays()) + ')' : ''} · ${period === 'month' ? t('periodMonth') : period === 'week' ? t('periodWeek') : t('periodDay')}`;
  const strip = (h) => h.replace(/<[^>]+>/g, '');
  const lines = [head, ''];
  if (period === 'week') { const ins = insights(cur, prev, summary(events, 'week', Date.now(), nightOf(settings)).series); if (ins.length) { lines.push(t('insTitle').toUpperCase()); ins.forEach(([, x]) => lines.push('- ' + x)); lines.push(''); } }
  for (const [key, list] of Object.entries(rows)) {
    lines.push(t(key === 'sleep' ? 'sleep' : key === 'bottle' ? 'bottle' : key === 'nursing' ? 'nursing' : key === 'pump' ? 'pump' : 'diaper').toUpperCase());
    for (const [l, v, d] of list) lines.push(`- ${l}: ${v}${strip(d) ? ' (' + strip(d) + ')' : ''}`);
    lines.push('');
  }
  lines.push(t('notMedical'));
  return lines.join('\n');
}
$('#period').onclick = (ev) => { const b = ev.target.closest('[data-p]'); if (b) { period = b.dataset.p; renderSummary(); } };
$('#btn-share').onclick = async () => {
  const text = summaryText(); if (!text) return toast(t('summaryEmpty'));
  try {
    if (await native.shareText(text, t('summary'))) return;
    if (navigator.share) await navigator.share({ title: t('summary'), text });
    else { await navigator.clipboard.writeText(text); toast(t('copied')); }
  } catch (e) { if (e.name !== 'AbortError') { try { await navigator.clipboard.writeText(text); toast(t('copied')); } catch { toast(t('shareFailed')); } } }
};

// ---------- sheet (bottom panel) ----------
let pendingBack = 0; // history.back() calls from closeSheet whose popstate has not arrived yet (iOS delivers it late)
function openSheet(html, bind) {
  // a transform on <body> (pull-to-refresh) would turn the fixed sheet into a body-relative one and leave it stuck
  document.body.style.transform = ''; document.body.classList.remove('pulling');
  $('#sheet').innerHTML = html;
  $('#sheet').classList.remove('hidden');
  $('#sheet-backdrop').classList.remove('hidden');
  bind?.($('#sheet'));
  if (!history.state?.sheet || pendingBack) history.pushState({ sheet: true }, '');
}
function closeSheet(fromBack) {
  if ($('#sheet').classList.contains('hidden')) return;
  $('#sheet').classList.add('hidden'); $('#sheet-backdrop').classList.add('hidden'); clearInterval(sheetTimer);
  if (!fromBack && history.state?.sheet) { pendingBack++; history.back(); }
}
window.addEventListener('popstate', () => {
  if (pendingBack) { pendingBack--; return; } // the late echo of our own history.back(): do not close a sheet opened since
  closeSheet(true);
});
// iOS: keep the sheet above the on-screen keyboard and the focused field in view.
if (window.visualViewport) {
  const vv = window.visualViewport, root = document.documentElement;
  const fit = () => {
    // a pinch-zoom also shrinks the visual viewport, so only count the gap as a keyboard while a field has focus
    const typing = document.activeElement?.matches('input:not([type=checkbox]), select, textarea');
    const kb = typing ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
    root.style.setProperty('--kb', kb + 'px'); root.style.setProperty('--vvh', Math.round(vv.height) + 'px');
    root.classList.toggle('kb', kb > 80);
  };
  vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
  document.addEventListener('focusin', fit); document.addEventListener('focusout', () => setTimeout(fit, 50)); fit();
}
$('#sheet').addEventListener('focusin', (ev) => {
  if (ev.target.matches('input, select')) setTimeout(() => { if (ev.target.isConnected && document.activeElement === ev.target) ev.target.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 300);
});
let sheetTimer;
$('#sheet-backdrop').onclick = () => closeSheet();

function toast(msg, undo, ms, top) {
  const el = $('#toast'); el.classList.toggle('top', !!top); el.onclick = () => el.classList.add('hidden'); // tap to dismiss
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? `<button id="undo">${t('undo')}</button>` : ''}`;
  el.classList.remove('hidden');
  if (undo) el.querySelector('#undo').onclick = () => { el.classList.add('hidden'); undo(); toast(t('undone')); };
  clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.add('hidden'), ms || (undo ? 6000 : 1800));
}
const vibrate = () => native.haptic();
// Runs a change, then offers to undo it. `fn` returns an undo function.
async function act(fn, msg = t('saved'), undoMs) {
  if (isLocked()) { toast(t('lockedToast')); openPaywall(); return; }
  try { const undo = await fn(); vibrate(); toast(msg, typeof undo === 'function' ? undo : null, undoMs); }
  catch (e) { console.error(e); toast(friendly(e, t)); }
}
const addU = async (ev) => { const id = await store.add(ev); return () => store.remove(id); };
const updU = async (e, patch) => {
  const before = Object.fromEntries(Object.keys(patch).map((k) => [k, e[k] ?? null]));
  await store.update(e.id, patch); older = older.map((x) => (x.id === e.id ? { ...x, ...patch } : x)); return () => store.update(e.id, before);
};
const delU = async (e) => { const { id, ...rest } = e; await store.remove(id); older = older.filter((x) => x.id !== id); return () => store.add(rest); };
window.addEventListener('store-error', (ev) => toast(ev.detail?.code === 'permission-denied' ? t('notAllowed') : (ev.detail?.message || 'Error')));

// ---------- tile actions ----------
function onSleep() {
  const r = running('sleep'), last = lastDone('sleep');
  const since = r ? r.start : last?.end;
  const minStart = r ? r.start : (last?.end ?? 0);
  const offsets = [0, 5, 10, 15, 30].filter((m) => Date.now() - m * MIN > minStart);
  const nt = r ? napTimer() : null; // nap countdown (null for night sleep or when the nap alert is off)
  const nightNow = isNightNow(settings);
  const nightRun = !!r && isNightSleep(r, nightOf(settings));
  openSheet(`<h3>${r ? t('asleepFor') : t('awakeFor')}</h3>
    ${since ? `<div class="big-timer" id="st">${dur(Date.now() - since)}</div>` : ''}
    ${nt ? `<p class="nap-line" id="st-nap">${esc(napLine(nt))}</p>` : ''}
    <p class="muted center">${r ? t(nightRun && new Date().getHours() >= 4 && new Date().getHours() < 12 ? 'wokeMorningWhen' : 'wokeUpWhen') : t(nightNow ? 'bedWhen' : 'fellAsleepWhen')}</p>
    <div class="choice offsets">${offsets.map((m) => `<button data-m="${m}" class="${m === 0 ? 'suggest' : ''}">${m === 0 ? t('now') : t('minAgo', { m })}</button>`).join('')}</div>
    <p class="muted center how-q">${t('howQ')}</p>
    <div class="how-chips" id="how">${HOWS.map((h) => `<button data-how="${h}" class="${r?.how === h ? 'on' : ''}" aria-pressed="${r?.how === h}">${icon(h, 26)}<span>${t('how_' + h)}</span></button>`).join('')}</div>
    ${r ? `<div class="sheet-actions"><button class="danger" id="sc">${t('cancelSleep')}</button></div>` : ''}`, (s) => {
    if (since) sheetTimer = setInterval(() => { const el = s.querySelector('#st'); if (el) el.textContent = dur(Date.now() - since); const n = s.querySelector('#st-nap'); if (n && nt) n.textContent = napLine(nt); }, 1000);
    let how = r?.how || null; // optional: how this sleep goes; saved together with the tap on a time
    s.querySelectorAll('[data-how]').forEach((b) => b.onclick = () => {
      how = how === b.dataset.how ? null : b.dataset.how;
      s.querySelectorAll('[data-how]').forEach((x) => { const on = x.dataset.how === how; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    });
    s.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => {
      const at = Date.now() - b.dataset.m * MIN; closeSheet();
      if (r) act(async () => {
        const others = ofType('sleep').filter((x) => x.end == null && x.id !== r.id);
        for (const o of others) await store.update(o.id, { end: at }); // both phones may have started one
        const ow = openWaking(r); // forgot "back to sleep": at most WAKING_CAP of it counts as awake
        const u2 = await closeWakings(r, ow ? Math.min(at, ow.start + WAKING_CAP) : at);
        const u1 = await updU(r, how ? { end: at, how } : { end: at });
        return () => { u1(); u2(); };
      }, t('stopSleep'), nightRun ? 12000 : undefined);
      else act(() => addU(how ? { type: 'sleep', start: at, end: null, how } : { type: 'sleep', start: at, end: null }), t('sleeping'));
    });
    s.querySelector('#sc')?.addEventListener('click', () => { closeSheet(); act(() => delU(r), t('deleted')); });
  });
}

// ---------- food: one tile, pick Breast / Formula / Pumping ----------
function nursingRunning(r) {
  openSheet(`<h3>${t('nursingNow')}</h3>
      <div class="big-timer" id="nt">${dur(Date.now() - r.start)}</div>
      <p class="muted center">${sideName(r.side)}</p>
      <div class="sheet-actions">
        <button class="ghost" id="ns">${t('switchSide', { s: sideName(other(r.side)) })}</button>
        <button class="primary" id="nx">${t('stop')}</button>
      </div>
      <div class="sheet-actions"><button class="danger" id="nc">${t('cancelEntry')}</button></div>`, (s) => {
    sheetTimer = setInterval(() => { const el = s.querySelector('#nt'); if (el) el.textContent = dur(Date.now() - r.start); }, 1000);
    s.querySelector('#nx').onclick = () => { closeSheet(); act(() => updU(r, { end: Date.now() })); };
    s.querySelector('#nc').onclick = () => { closeSheet(); act(() => delU(r), t('deleted')); };
    s.querySelector('#ns').onclick = () => {
      closeSheet(); const now = Date.now();
      act(async () => { const u1 = await updU(r, { end: now }); const u2 = await addU({ type: 'nursing', side: other(r.side), start: now, end: null }); return () => { u2(); u1(); }; }, sideName(other(r.side)));
    };
  });
}
// Quick amounts follow what she really drinks: centred on the median of the last ~10 entries (past 21 days), so the
// shortcuts grow with her. Fewer than 3 entries -> the fixed starter list.
function typicalMl(type) {
  const since = Date.now() - 21 * 864e5;
  const v = ofType(type).filter((e) => e.ml > 0 && e.start >= since).slice(0, 10).map((e) => e.ml).sort((a, b) => a - b);
  if (v.length < 3) return null;
  return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
}
const mlBody = (type, opts, max, sideChoice) => {
  const med = typicalMl(type);
  if (unit === 'oz') { // whole-ounce shortcuts
    const c = med ? Math.max(1, Math.round(med / OZ)) : 4;
    const first = Math.max(1, c - 2);
    opts = [0, 1, 2, 3, 4, 5].map((i) => Math.round((first + i) * OZ));
  } else if (med) {
    const step = med < 90 ? 10 : 20;
    const first = Math.max(step, Math.round(med / step) * step - 2 * step);
    opts = [0, 1, 2, 3, 4, 5].map((i) => first + i * step);
  }
  const last = ofType(type)[0];
  const lastMl = last?.ml;
  const html = `${sideChoice ? `<div class="choice three" id="pside">${['L', 'R', 'both'].map((k) => `<button data-s="${k}" class="${k === (last?.side || 'both') ? 'on' : ''}">${sideLabel(k)}</button>`).join('')}</div>` : ''}
    <div class="choice three">${opts.map((v) => `<button data-ml="${v}" class="${v === lastMl ? 'suggest' : ''}">${vol(v)}</button>`).join('')}</div>
    <div class="inline"><input id="mlc" type="number" inputmode="decimal" step="${unit === 'oz' ? '0.5' : '1'}" min="0.5" max="${vnum(max)}" placeholder="${unit}" value="${lastMl && !opts.includes(lastMl) ? vnum(lastMl) : ''}"><button class="primary" id="mls">${t('save')}</button></div>`;
  const bind = (s) => {
    let side = last?.side || 'both';
    s.querySelectorAll('[data-s]').forEach((b) => b.onclick = () => { side = b.dataset.s; s.querySelectorAll('[data-s]').forEach((x) => x.classList.toggle('on', x === b)); });
    const save = (ml) => { if (!(ml > 0)) return; closeSheet(); act(() => addU({ type, ml, ...(sideChoice ? { side } : {}), start: Date.now(), end: Date.now() })); };
    s.querySelectorAll('[data-ml]').forEach((b) => b.onclick = () => save(+b.dataset.ml));
    s.querySelector('#mls').onclick = () => save(toMl(+s.querySelector('#mlc').value));
  };
  return { html, bind };
};
function foodBody(tab) {
  if (tab === 'bottle') return mlBody('bottle', [30, 60, 90, 120, 150, 180], 500, false);
  if (tab === 'pump') return mlBody('pump', [30, 60, 90, 120, 150], 600, false);
  const last = ofType('nursing')[0];
  const next = last ? other(last.side) : 'L';
  return {
    html: `${last ? `<p class="muted center">${t('nextSide', { s: sideName(next) })}</p>` : ''}
    <div class="choice two">
      <button data-side="L" class="${next === 'L' ? 'suggest' : ''}">${t('left')}</button>
      <button data-side="R" class="${next === 'R' ? 'suggest' : ''}">${t('right')}</button>
    </div>`,
    bind: (s) => s.querySelectorAll('[data-side]').forEach((b) => b.onclick = () => {
      closeSheet(); act(() => addU({ type: 'nursing', side: b.dataset.side, start: Date.now(), end: null }), t('nursingNow'));
    }),
  };
}
let foodTab = localStorage.getItem('feed') === 'm' ? 'bottle' : null; // answered in the welcome steps, on this phone only
function onFood(tab) {
  const r = running('nursing');
  if (r) return nursingRunning(r);
  const tabs = ['nursing', 'bottle', 'pump'];
  tab = tab || (tabs.includes(foodTab) ? foodTab : tabs[0]);
  foodTab = tab;
  const body = foodBody(tab);
  const lastMl = [ofType('bottle')[0], ofType('pump')[0]].filter(Boolean).sort((x, y) => y.start - x.start)[0];
  openSheet(`<h3>${t('food')}</h3>
    ${lastMl ? `<button class="repeat" id="repeat">↻ ${t('repeatLast', { x: `${t(lastMl.type)} ${vol(lastMl.ml)}` })}</button>` : ''}
    ${tabs.length > 1 ? `<div class="choice three" id="ftabs">${tabs.map((k) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${t(k)}</button>`).join('')}</div>` : ''}
    <p class="muted center small">${t(tab === 'nursing' ? 'foodHintBreast' : tab === 'bottle' ? 'foodHintFormula' : 'foodHintPump', { u: unit })}</p>
    ${body.html}`, (s) => {
    s.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => onFood(b.dataset.tab));
    s.querySelector('#repeat')?.addEventListener('click', () => { closeSheet(); act(() => addU({ type: lastMl.type, ml: lastMl.ml, start: Date.now(), end: Date.now() })); });
    body.bind(s);
  });
}

function onDiaper() {
  openSheet(`<h3>${t('whichDiaper')}</h3>
    <div class="choice three">${['pee', 'poo', 'both'].map((k) => `<button data-k="${k}">${t(k)}</button>`).join('')}</div>`, (s) => {
    s.querySelectorAll('[data-k]').forEach((b) => b.onclick = () => {
      closeSheet(); act(() => addU({ type: 'diaper', kind: b.dataset.k, start: Date.now(), end: Date.now() }));
    });
  });
}

function onScreen() {
  const opts = [15, 30, 45, 60, 90, 120];
  openSheet(`<h3>📱 ${t('screen')}</h3><p class="muted center small">${t('screenToday', { m: mins(screenToday()) })}</p>
    <div class="choice three">${opts.map((v) => `<button data-m="${v}">${mins(v)}</button>`).join('')}</div>
    <div class="inline"><input id="scm" type="number" inputmode="numeric" min="1" max="600" placeholder="${t('screenMins')}"><button class="primary" id="scs">${t('save')}</button></div>`, (s) => {
    const save = (m) => { if (!(m > 0)) return; closeSheet(); act(() => addU({ type: 'screen', mins: m, start: Date.now(), end: Date.now() })); };
    s.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => save(+b.dataset.m));
    s.querySelector('#scs').onclick = () => save(+s.querySelector('#scm').value);
  });
}
const TAP = { sleep: onSleep, food: onFood, diaper: onDiaper, screen: onScreen };
document.querySelectorAll('.tile').forEach((el) => el.onclick = () => { if (held) { held = false; return; } TAP[el.dataset.type](); });
// Hold the diaper card: wet diaper logged at once (the most common one), with Undo. One thumb, no sheet, no looking.
let held = false;
(() => {
  const el = document.querySelector('.tile[data-type=diaper]'); let timer, x0, y0;
  const stop = () => clearTimeout(timer);
  el.addEventListener('pointerdown', (e) => { held = false; x0 = e.clientX; y0 = e.clientY; stop(); timer = setTimeout(() => { held = true; act(() => addU({ type: 'diaper', kind: 'pee', start: Date.now(), end: Date.now() }), `${t('diaper')} · ${t('pee')}`); }, 600); });
  el.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - x0, e.clientY - y0) > 10) stop(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, stop);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
})();

// ---------- edit / add ----------
const toLocalInput = (ts) => { const d = new Date(ts); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fromLocalInput = (v) => (v ? new Date(v).getTime() : null);

function openEditor(e) {
  const isNew = !e.id;
  const hasEnd = e.type === 'sleep' || e.type === 'nursing';
  openSheet(`<h3>${ICON[e.type]} ${esc(e.type === 'daily' ? e.item : t(e.type))} · ${isNew ? t('newEntry') : t('editEntry')}</h3>
    <label class="field">${t('start')}<input id="es" type="datetime-local" value="${toLocalInput(e.start)}"></label>
    ${hasEnd ? `<label class="field">${t('end')}<input id="ee" type="datetime-local" value="${e.end ? toLocalInput(e.end) : ''}"></label>` : ''}
    ${e.type === 'nursing' ? `<label class="field">${t('side')}<select id="eside"><option value="L">${t('left')}</option><option value="R">${t('right')}</option></select></label>` : ''}
    ${e.type === 'bottle' || e.type === 'pump' ? `<label class="field">${t('amount', { u: unit })}<input id="eml" type="number" inputmode="decimal" step="${unit === 'oz' ? '0.5' : '1'}" min="0.5" value="${e.ml ? vnum(e.ml) : ''}"></label>` : ''}
    ${e.type === 'screen' ? `<label class="field">${t('screenMins')}<input id="emin" type="number" inputmode="numeric" min="1" value="${e.mins || ''}"></label>` : ''}
    ${e.type === 'sleep' ? `<label class="field">${t('howQ')}<select id="ehow"><option value="">—</option>${HOWS.map((h) => `<option value="${h}">${t('how_' + h)}</option>`).join('')}</select></label>` : ''}
    ${e.type === 'waking' ? `<label class="field">${t('wakingQ')}<select id="ecalm"><option value="">—</option>${CALMS.map((c) => `<option value="${c}">${t('calm_' + c)}</option>`).join('')}</select></label>` : ''}
    ${e.type === 'diaper' ? `<label class="field">${t('kind')}<select id="ekind">${['pee', 'poo', 'both'].map((k) => `<option value="${k}">${t(k)}</option>`).join('')}</select></label>` : ''}
    <p class="error" id="eerr"></p>
    <div class="sheet-actions">
      ${isNew ? `<button class="ghost" id="ec">${t('cancel')}</button>` : `<button class="danger" id="ed">${t('delete')}</button>`}
      <button class="primary" id="ev">${t('save')}</button>
    </div>`, (s) => {
    if (e.side && e.type === 'nursing') s.querySelector('#eside').value = e.side;
    if (e.kind) s.querySelector('#ekind').value = e.kind;
    if (e.how) s.querySelector('#ehow').value = e.how;
    if (e.calm) s.querySelector('#ecalm').value = e.calm;
    s.querySelector('#ec')?.addEventListener('click', () => closeSheet());
    s.querySelector('#ed')?.addEventListener('click', () => { closeSheet(); act(() => delU(e), t('deleted')); });
    s.querySelector('#ev').onclick = () => {
      const start = fromLocalInput(s.querySelector('#es').value) || Date.now();
      const out = { type: e.type, start };
      if (e.type === 'daily') out.item = e.item;
      if (hasEnd) {
        out.end = fromLocalInput(s.querySelector('#ee').value);
        if (out.end != null && out.end <= start) { s.querySelector('#eerr').textContent = t('endBeforeStart'); return; }
      } else out.end = start;
      if (e.type === 'nursing') out.side = s.querySelector('#eside').value;
      if (e.type === 'bottle' || e.type === 'pump') { out.ml = toMl(+s.querySelector('#eml').value); if (!(out.ml > 0)) return; }
      if (e.type === 'screen') { out.mins = +s.querySelector('#emin').value; if (!(out.mins > 0)) return; }
      if (e.type === 'diaper') out.kind = s.querySelector('#ekind').value;
      if (e.type === 'waking') { const c = s.querySelector('#ecalm').value; if (c) out.calm = c; else if (e.calm) out.calm = null; }
      if (e.type === 'sleep') { const h = s.querySelector('#ehow').value; if (h) out.how = h; else if (e.how) out.how = null; } // null clears it
      closeSheet();
      act(() => (isNew ? addU(out) : updU(e, out)));
    };
  });
}

$('#history-list').onclick = (ev) => {
  const row = ev.target.closest('.row'); if (!row) return;
  const id = row.dataset.id.startsWith('wake-') ? row.dataset.id.slice(5) : row.dataset.id;
  const e = loaded().find((x) => x.id === id); if (e) openEditor(e);
};
$('#filters').onclick = (ev) => { const b = ev.target.closest('[data-f]'); if (b) { filter = b.dataset.f; renderHistory(); } };
$('#btn-add').onclick = () => {
  openSheet(`<h3>${t('which')}</h3><div class="choice two">${types().map((k) => `<button data-t="${k}">${ICON[k]} ${t(k)}</button>`).join('')}</div>`, (s) => {
    s.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => {
      const type = b.dataset.t, now = Date.now();
      const draft = { type, start: now - (type === 'sleep' ? HOUR : type === 'nursing' ? 15 * MIN : 0), end: now };
      if (type === 'nursing') draft.side = 'L';
      if (type === 'pump') { draft.ml = ofType('pump')[0]?.ml || 90; }
      if (type === 'bottle') draft.ml = ofType('bottle')[0]?.ml || 90;
      if (type === 'diaper') draft.kind = 'pee';
      if (type === 'screen') draft.mins = 30;
      openEditor(draft);
    });
  });
};


// ---------- Puntadas (coins, streak, shop) ----------
// Hidden for families until appConfig.rewards is true. To preview: open the app with ?rewards=1 once (remembered on this device; ?rewards=0 clears it).
if (location.search.includes('rewards=')) localStorage.setItem('rewards', location.search.includes('rewards=1') ? '1' : '0');
const isCare = () => !!store && store.role?.() === 'cuidador'; // grandmother / nanny: logs only, sees today
const MAX_BABIES = 4; // children per family (keeps one subscription for one household)
const rewardsOn = () => !isCare() && (appConfig.rewards || localStorage.getItem('rewards') === '1');
let rw = null, rwLoading = false, rwFailed = false, paidCoins = 0, unsubWallet = null;
const coinsOn = () => appConfig.buyCoins && appConfig.useServerFunctions && purchases.canBuy();
async function rewardsTick() {
  const nav = $('#nav-rewards'); if (!nav) return;
  nav.classList.toggle('hidden', !rewardsOn());
  if (!rewardsOn() || !store) return;
  if (!rw) {
    if (rwLoading || rwFailed) return; rwLoading = true;
    // Before the new Firestore rules are deployed this read is denied: show a calm note instead of an error, and do not retry in a loop.
    try { rw = await store.loadRewards(); } catch (e) { console.error(e); rwFailed = true; rwLoading = false; if (!$('#view-rewards').classList.contains('hidden')) renderRewards(); return; }
    rwLoading = false;
  }
  if (coinsOn() && !unsubWallet) unsubWallet = store.subscribeWallet((v) => { paidCoins = v; if (!$('#view-rewards').classList.contains('hidden')) renderRewards(); });
  const { patch, state } = R.settle(rw, loaded());
  if (Object.keys(patch.days).length || Object.keys(patch.bonus).length) { rw = state; store.saveRewards(patch).catch((e) => console.error(e)); }
  if (!$('#view-rewards').classList.contains('hidden')) renderRewards();
}
function duelCard() {
  const d = R.weeklyDuel(loaded()), who = d.people.slice(0, 2);
  if (who.length < 2) return `<div class="rw-card"><h3>${t('rwDuel')}</h3><p class="muted small">${t('rwDuelNone')}</p></div>`;
  const max = Math.max(1, ...who.map((w) => d.thisWeek[w]));
  const rows = who.map((w) => `<div class="rw-duel"><span>${esc(w)}</span><div class="rw-bar"><i style="width:${Math.round(d.thisWeek[w] / max * 100)}%"></i></div><b>${d.thisWeek[w]}</b></div>`).join('');
  const [a, b2] = who, la = d.lastWeek[a], lb = d.lastWeek[b2];
  const last = la + lb === 0 ? '' : la === lb ? t('rwDuelTie') : t('rwDuelLast', { w: esc(la > lb ? a : b2), n: Math.abs(la - lb) });
  return `<div class="rw-card"><h3>${t('rwDuel')}</h3>${rows}<p class="muted small">${t('rwDuelHelp')}</p>${last ? `<p class="small">${last}</p>` : ''}</div>`;
}
function renderRewards() {
  if (!rw) { if (rwFailed) $('#rewards-body').innerHTML = `<div class="rw-card"><p class="muted">${t('rwUnavailable')}</p></div>`; else rewardsTick(); return; }
  const now = Date.now(), today = R.dayKey(now), bal = R.balance(rw, paidCoins);
  const todayEvs = loaded().filter((e) => R.dayKey(e.start) === today), td = R.scoreDay(todayEvs);
  const st = R.streakOf(rw, now, td.pts > 0);
  const wk = R.weekStart(today); let wn = 0; const dots = [];
  for (let i = 0; i < 7; i++) { const k = R.addDays(wk, i), on = k === today ? td.pts > 0 : (rw.days[k] || 0) > 0; if (on) wn++; dots.push([k, on]); }
  const restUsed = (k) => !((rw.days[k] || 0) > 0) && k < today && k >= (Object.keys(rw.days).filter((x) => rw.days[x] > 0).sort()[0] || today) && (st.rest[R.weekStart(k)] || 0) <= R.REST_PER_WEEK;
  const dow = [...Array(7)].map((_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(getLang(), { weekday: 'narrow' }));
  const shop = R.CATALOG.map((c) => {
    const status = R.canBuy(rw, c.id, paidCoins);
    const act = status === 'owned' ? `<a href="${c.file}" target="_blank" rel="noopener">${t('rwOpen')}</a>`
      : status === 'soon' ? `<button disabled>${t('rwSoon')}</button>`
        : `<button data-buy="${c.id}" ${status === 'poor' ? 'disabled' : ''}>${status === 'poor' ? t('rwPoor', { n: c.price - bal }) : t('rwBuy')}</button>`;
    return `<div class="rw-item"><div class="ic">${c.icon}</div><div class="tx"><b>${esc(t('rs_' + c.id))}</b><small>${esc(t('rsd_' + c.id))}</small><small>🧶 ${c.price}</small></div>${act}</div>`;
  }).join('');
  $('#rewards-body').innerHTML = `
    <div class="rw-hero"><div class="coin">${t('rwCoins')}</div><div class="num">🧶 ${bal}</div>
      <div class="today">${td.pts ? t('rwToday', { n: td.pts }) : t('rwTodayZero')}</div>${paidCoins ? `<div class="today">${t('rwPaid', { n: paidCoins })}</div>` : ''}</div>
    <div class="rw-card"><h3>${t('rwStreakTitle')}</h3>
      <div class="rw-streak"><b>${st.current}</b><span>${st.current ? t('rwStreakDays', { n: '' }).trim() : ''}</span><span class="muted small" style="margin-left:auto">${st.best ? t('rwStreakBest', { n: st.best }) : ''}</span></div>
      ${st.current ? '' : `<p class="muted small">${t('rwStreakNone')}</p>`}
      <div class="rw-dots">${dots.map(([k, on], i) => `<span class="${on ? 'on' : (restUsed(k) ? 'rest' : '')} ${k === today ? 'now' : ''}"><i></i>${dow[i]}</span>`).join('')}</div>
      <p class="muted small">${t('rwStreakHelp')}</p></div>
    <div class="rw-card"><h3>${t('rwDayCap', { n: td.pts, cap: R.DAY_CAP })}</h3>
      <div class="rw-bar"><i style="width:${Math.round(td.pts / R.DAY_CAP * 100)}%"></i></div><p class="muted small">${t('rwDayHelp')}</p>
      <h3 style="margin-top:12px">${t('rwWeek', { n: wn, goal: R.WEEK_GOAL_DAYS })}</h3>
      <div class="rw-bar"><i style="width:${Math.min(100, Math.round(wn / R.WEEK_GOAL_DAYS * 100))}%"></i></div><p class="muted small">${t('rwWeekHelp', { goal: R.WEEK_GOAL_DAYS, b: R.WEEK_BONUS })}</p></div>
    <div class="rw-card"><h3>${t('rwShop')}</h3>${shop}<p class="muted small">${t('rwShopHelp')}</p></div>
    ${coinsOn() ? `<div class="rw-card"><h3>${t('rwPacks')}</h3><div id="rw-packs" class="muted small">…</div><p class="muted small">${t('rwPacksHelp')}</p></div>` : ''}
    ${duelCard()}
    <div class="rw-card"><h3>${t('rwLeague')}</h3><p class="muted small">${t('rwLeagueText')}</p></div>`;
  if (coinsOn()) loadPacks();
  document.querySelectorAll('[data-buy]').forEach((b) => b.onclick = async () => {
    const c = R.CATALOG.find((x) => x.id === b.dataset.buy);
    if (R.canBuy(rw, c.id, paidCoins) !== 'ok' || !confirm(t('rwBuyAsk', { n: c.price }))) return;
    const eb = Math.max(0, R.earnedBalance(rw));
    try {
      if (coinsOn() && eb < c.price) { await store.redeemGuide(c.id, eb); rw = await store.loadRewards(); } // part of the price comes from bought coins: the server settles it
      else { rw = { ...rw, owned: [...rw.owned, c.id] }; await store.saveRewards({ days: {}, bonus: {}, owned: [c.id] }); }
      toast(t('rwBought'));
    } catch (e) { console.error(e); rw = { ...rw, owned: rw.owned.filter((x) => x !== c.id) }; toast(t('rwPackErr')); }
    renderRewards();
  });
}
async function loadPacks() {
  const box = $('#rw-packs'); if (!box) return;
  try {
    await purchases.setup(store.familyId());
    const packs = await purchases.coinPacks();
    box.innerHTML = packs.map((p) => `<div class="rw-item"><div class="ic">🧶</div><div class="tx"><b>${p.coins}</b></div><button data-pack="${esc(p.id)}">${esc(p.price)}</button></div>`).join('') || t('rwPackErr');
    box.querySelectorAll('[data-pack]').forEach((b) => b.onclick = async () => {
      try { if (await purchases.buy(packs.find((p) => p.id === b.dataset.pack))) toast(t('rwPackOk')); } catch (e) { console.error(e); toast(t('rwPackErr')); }
    });
  } catch (e) { console.error(e); box.textContent = t('rwPackErr'); }
}

// ---------- Salud (growth, vaccines, temperature, medicines, pediatrician report) ----------
// Hidden for families until appConfig.health is true (the `health` rules must be live first). Preview: open the app with ?health=1 once (?health=0 clears it).
if (location.search.includes('health=')) localStorage.setItem('health', location.search.includes('health=1') ? '1' : '0');
const healthOn = () => !isCare() && (appConfig.health || localStorage.getItem('health') === '1');
const health = createHealth({
  $, t, esc, openSheet, closeSheet, act, toast,
  store: () => store, settings: () => settings, events: loaded, lang: getLang, imperial: () => unit === 'oz',
  ago, dur, vol, num: (v) => num(v), ageLabel,
});

// ---------- night shifts (who covers which stretch, hand-over, night quilt) ----------
// Hidden for families until appConfig.handover is true (the `night` rules must be live first). Preview: open the app with ?relevo=1 once (?relevo=0 clears it).
if (location.search.includes('relevo=')) localStorage.setItem('relevo', location.search.includes('relevo=1') ? '1' : '0');
const handoverOn = () => appConfig.handover || localStorage.getItem('relevo') === '1';
const shifts = createShifts({
  $, t, esc, act, clock, dur, native, on: handoverOn, isCare, store: () => store, settings: () => settings, events: () => events, night: () => nightOf(settings),
  render, foodDetail: (e) => (e.type === 'nursing' ? sideName(e.side) + (e.end ? ' ' + dur(e.end - e.start) : '') : vol(e.ml)), notify: notifyNow,
});
// Says something at this moment: on screen if the app is in front, as a phone notice if it is in the background.
async function notifyNow(id, title, body) {
  if (document.visibilityState === 'visible') { toast(title, null, 6000, true); vibrate(); return; }
  if (localStorage.getItem('notify') !== '1') return;
  if (native.isNative()) { native.scheduleAlert(id, Date.now() + 1000, title, body).catch(() => {}); return; }
  if (window.Notification?.permission !== 'granted') return;
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg) reg.showNotification(title, { body, icon: 'icons/icon-192.png', tag: String(id), renotify: true }); else new Notification(title, { body });
}

// ---------- navigation & settings ----------
document.querySelectorAll('nav button').forEach((b) => b.onclick = () => {
  document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'));
  $(`#view-${b.dataset.view}`).classList.remove('hidden');
  if (b.dataset.view === 'history') renderHistory();
  if (b.dataset.view === 'summary') renderSummary();
  if (b.dataset.view === 'rewards') renderRewards();
  if (b.dataset.view === 'health') health.render();
});
// Swipe left/right on the main screens moves to the next/previous tab (same order as the bottom bar).
// Ignored while a sheet is open, on form controls and inside horizontally scrollable areas.
{
  let sx = null, sy = 0, st = 0;
  const blocked = (el) => {
    if (!$('#sheet').classList.contains('hidden')) return true;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(n.tagName)) return true;
      if (n.scrollWidth > n.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)) return true;
    }
    return false;
  };
  window.addEventListener('touchstart', (e) => {
    sx = e.touches.length === 1 && !blocked(e.target) ? e.touches[0].clientX : null;
    sy = e.touches[0].clientY; st = Date.now();
  }, { passive: true });
  window.addEventListener('touchend', (e) => {
    if (sx === null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    sx = null;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8 || Date.now() - st > 700) return;
    const btns = [...document.querySelectorAll('nav button')].filter((b) => !b.classList.contains('hidden'));
    const i = btns.findIndex((b) => b.classList.contains('active'));
    const n = btns[i + (dx < 0 ? 1 : -1)];
    if (n) n.click();
  }, { passive: true });
}
$('#set-lang').onchange = (e) => { setLang(e.target.value); render(); renderSettings(); };
document.querySelectorAll('[data-lang]').forEach((b) => b.onclick = () => { setLang(b.dataset.lang); $('#set-lang').value = getLang(); });
// Tapping the name in the header goes to Settings with the name field ready.
$('#baby-name').onclick = () => { if (isCare()) return; document.querySelector('nav [data-view=settings]').click(); $('#set-name').focus(); };
$('#set-name').onchange = (e) => store.saveSettings({ babyName: e.target.value.trim() });
$('#set-nfrom').onchange = (e) => store.saveSettings({ nightFrom: e.target.value || '19:00' });
$('#set-nto').onchange = (e) => store.saveSettings({ nightTo: e.target.value || '07:00' });
$('#set-unit').onchange = (e) => { unit = e.target.value; localStorage.setItem('unit', unit); render(); renderSettings(); };
$('#set-sex').onchange = (e) => store.saveSettings({ sex: e.target.value });
$('#set-birth').onchange = (e) => store.saveSettings({ birthDate: e.target.value });
$('#set-notify').onchange = async (e) => {
  if (e.target.checked) {
    const p = native.isNative() ? ((await native.askNotifyPermission()) ? 'granted' : 'denied') : 'Notification' in window ? await Notification.requestPermission() : 'denied';
    if (p !== 'granted') { e.target.checked = false; toast(t('notifyDenied')); return; }
    localStorage.setItem('notify', '1');
  } else localStorage.removeItem('notify');
  scheduleAlerts(); renderSettings();
};
$('#btn-logout').onclick = () => store.logout();
// Small version line (login + Settings): app build number (= Android versionCode) inside the store apps, short commit on the web.
{ const native = window.Capacitor?.isNativePlatform?.(), v = native ? `${window.Capacitor.getPlatform()} · build ${appConfig.appBuild}` : `web · ${String(appConfig.webVersion).slice(0, 7)}`;
  document.querySelectorAll('.app-version').forEach((el) => { el.textContent = `${t('versionLabel')} ${v}`; }); }
if (window.Capacitor?.getPlatform?.() === 'ios') $('#btn-login-apple').classList.remove('hidden'); // only inside the iPhone app
$('#btn-login-apple').onclick = () => store.loginApple().catch((e) => { $('#login-error').textContent = friendly(e, t); });
const loginGuard = (fn) => async () => {
  $('#login-error').textContent = '';
  if (!$('#consent').checked) { $('#login-error').textContent = t('needConsent'); return; }
  localStorage.setItem('consentPending', String(Date.now()));
  // Never leave the tap without a reaction: say we are opening Google, and if nothing comes back (blocked window on iPhone) say what to try.
  $('#login-error').textContent = t('loginOpening');
  const slow = setTimeout(() => { $('#login-error').textContent = t('loginNoWindow'); }, 15000);
  try { await fn(); $('#login-error').textContent = ''; } catch (e) { console.error(e); $('#login-error').textContent = friendly(e, t) || t('loginNoWindow'); }
  finally { clearTimeout(slow); }
};
$('#btn-login').onclick = loginGuard(() => store.login());
$('#btn-login-apple').onclick = loginGuard(() => store.loginApple());
const emailArgs = () => { const e = $('#login-email').value.trim(), p = $('#login-pass').value; if (!e || !p) throw new Error(t('needEmail')); return [e, p]; };
$('#btn-email-in').onclick = loginGuard(() => store.loginEmail(...emailArgs()));
$('#btn-email-up').onclick = loginGuard(() => store.signUpEmail(...emailArgs()));
$('#btn-verified').onclick = async () => {
  try { const u = await store.refreshUser(); if (u.verified) location.reload(); else $('#verify-msg').textContent = t('verifyNot'); } catch (e) { $('#verify-msg').textContent = friendly(e, t); }
};
$('#btn-resend').onclick = async () => { try { await store.resendVerification(); $('#verify-msg').textContent = t('verifySent'); } catch (e) { $('#verify-msg').textContent = friendly(e, t); } };
$('#btn-verify-logout').onclick = () => store.logout();
$('#btn-email-reset').onclick = async () => {
  const e = $('#login-email').value.trim(); if (!e) { $('#login-error').textContent = t('needEmail'); return; }
  try { await store.resetPassword(e); $('#login-error').textContent = t('resetSent'); } catch (err) { $('#login-error').textContent = friendly(err, t); }
};

function renderSettings() {
  $('#set-lang').value = getLang();
  renderBabyList();
  $('#sec-baby').textContent = settings.babyName ? t('babySettings', { n: settings.babyName }) : t('babySettingsNone');
  $('#btn-export').textContent = t('exportBaby', { n: settings.babyName || t('babyNoName') });
  $('#btn-delete-baby').textContent = t('delBabyBtn', { n: settings.babyName || t('babyNoName') });
  $('#set-name').value = settings.babyName || '';
  $('#set-name').placeholder = t('babyName');
  $('#set-birth').value = settings.birthDate || '';
  $('#set-unit').value = unit;
  $('#set-sex').value = settings.sex === 'boy' ? 'boy' : 'girl';
  $('#set-dim').checked = settings.dimNight !== false;
  $('#set-screen').checked = !!settings.screenTime;
  renderDailyItems();
  $('#set-nfrom').value = settings.nightFrom || '19:00';
  $('#set-nto').value = settings.nightTo || '07:00';
  $('#set-notify').checked = localStorage.getItem('notify') === '1';
  $('#notify-note').textContent = native.isNative() ? t('notifyNoteApp') : t('notifyNote');
  renderAlertSettings(); renderBedPlan(); renderRefs(); shifts.renderSettings();
  $('#who').textContent = store?.user && !isLocal ? t('signedInAs', { e: store.user.email }) : '';
  $('#mode-note').textContent = isLocal ? t('localMode') : '';
  $('#btn-logout').classList.toggle('hidden', isLocal);
}

// ---------- gradual bedtime plan ----------
const minToInput = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const inputToMin = (v) => { const [h, m] = (v || '').split(':').map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null; };
const minClock = (m) => clock(new Date(2000, 0, 1, Math.floor(m / 60), m % 60).getTime());
function renderBedPlan() {
  const box = $('#bedplan'); if (!box) return;
  if (box.contains(document.activeElement) && document.activeElement.matches('input,select')) return; // don't rebuild while someone is choosing a time
  const bp = bedPlan(settings.bedPlan, Date.now());
  if (bp) {
    const next = bp.done ? '' : t('bpNext', { d: bp.daysLeft, b: minClock(((bp.min + bp.dir * settings.bedPlan.step) % 1440 + 1440) % 1440) });
    box.innerHTML = `<div class="bp-now"><small>${esc(t('bpToday'))}</small><b>${minClock(bp.min)}</b></div>
      <div class="bp-bar" role="img" aria-label="${bp.steps}/${bp.need}"><i style="width:${Math.round(100 * bp.steps / bp.need)}%"></i></div>
      <p class="muted small">${esc(t('bpGoal', { b: minClock(bp.target) }))}${next ? ' · ' + esc(next) : ''}</p>
      ${bp.wake ? `<div class="bp-now"><small>${esc(t('bpWakeToday'))}</small><b>${minClock(bp.wake.min)}</b></div><p class="muted small">${esc(t('bpGoal', { b: minClock(bp.wake.target) }))}</p>` : ''}
      ${bp.done ? `<p class="small">${esc(t('bpDone'))}</p>` : ''}
      <button class="ghost wide" id="bp-stop">${esc(t(bp.done ? 'bpFinish' : 'bpStop'))}</button>`;
    return;
  }
  const pat = pattern(events, Date.now(), nightOf(settings));
  const sel = (id, list, cur, lab) => `<select id="${id}">${list.map((v) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(lab(v))}</option>`).join('')}</select>`;
  box.innerHTML = `<p class="muted small">${esc(t('bpHelp'))}</p>
    <div class="two-cols"><label class="field"><span>${esc(t('bpFrom'))}</span><input id="bp-start" type="time" value="${minToInput(pat.bedMin ?? 22 * 60)}"></label>
    <label class="field"><span>${esc(t('bpTo'))}</span><input id="bp-target" type="time" value="${minToInput(20 * 60 + 30)}"></label></div>
    <label class="check"><input id="bp-wake-on" type="checkbox"> <span>${esc(t('bpWakeToo'))}</span></label>
    <div id="bp-wake-box" class="two-cols hidden"><label class="field"><span>${esc(t('bpWakeFrom'))}</span><input id="bp-wstart" type="time" value="08:30"></label>
    <label class="field"><span>${esc(t('bpWakeTo'))}</span><input id="bp-wtarget" type="time" value="07:00"></label></div>
    <div class="two-cols"><label class="field"><span>${esc(t('bpStep'))}</span>${sel('bp-step', STEPS, 15, (v) => t('bpMin', { n: v }))}</label>
    <label class="field"><span>${esc(t('bpEvery'))}</span>${sel('bp-every', EVERY, 3, (v) => t('bpDays', { n: v }))}</label></div>
    <button class="primary wide" id="bp-start-btn">${esc(t('bpStart'))}</button><p class="muted small" id="bp-err"></p>`;
}
$('#bedplan').addEventListener('change', (e) => { if (e.target.id === 'bp-wake-on') $('#bp-wake-box').classList.toggle('hidden', !e.target.checked); });
$('#bedplan').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  let plan = null;
  if (b.id === 'bp-start-btn') {
    const w = $('#bp-wake-on').checked ? { wStart: inputToMin($('#bp-wstart').value), wTarget: inputToMin($('#bp-wtarget').value) } : {};
    plan = newPlan(inputToMin($('#bp-start').value), inputToMin($('#bp-target').value), Date.now(), { step: +$('#bp-step').value, every: +$('#bp-every').value, ...w });
    if (!bedPlan(plan, Date.now())) { $('#bp-err').textContent = t('bpBad'); return; }
  } else if (b.id !== 'bp-stop') return;
  await store.saveSettings({ bedPlan: plan });
  settings = { ...settings, bedPlan: plan };
  scheduleAlerts(); renderSettings(); renderHome();
});

// ---------- alert settings + reference table ----------
const SRC_KEY = { pattern: 'napBy_pattern', age: 'napBy_age', custom: 'napBy_custom', default: 'napBy_default' };
function alertCurrentValue(key) {
  const c = alertConfig(key), d = ageDays();
  if (c.mode === 'custom') return `${c.minutes} min${t('napBy_custom')}`;
  if (key === 'nap') { const tg = napTarget(c, d, pattern(events, Date.now(), nightOf(settings)).napMs); return dur(tg.ms) + t(SRC_KEY[tg.source]); }
  const pt = pattern(events, Date.now(), nightOf(settings));
  if (key === 'sleepWindow' && pt.wakeMs) return dur(pt.wakeMs) + t('napBy_pattern');
  if (key === 'lastNap') return t('alertLastNapNow');
  if (key === 'bed') { const bp = bedPlan(settings.bedPlan, Date.now()); if (bp) return clock(new Date().setHours(0, bp.min, 0, 0)) + t('napBy_plan'); }
  if (key === 'bed') return pt.bedMin != null ? clock(new Date().setHours(0, pt.bedMin, 0, 0)) + t('napBy_pattern') : t('alertBedLearning');
  if (key === 'feed' && pt.feedMs) return dur(pt.feedMs) + t('napBy_pattern');
  if (key === 'sleepWindow') { const r = refWake(d); return r ? `${dur(r.min)}–${dur(r.max)}${t('napBy_age')}` : t('needBirth'); }
  const r = feedRef(d);
  return r ? `${dur(r.max)}${t('napBy_age')}` : d == null ? t('needBirth') : t('alertNoRef');
}
function renderAlertSettings() {
  const box = $('#alerts-list');
  if (document.activeElement?.matches?.('#alerts-list input[type=number]')) return; // don't rebuild while someone is typing a number
  box.innerHTML = ALERT_KEYS.map((key) => {
    const c = alertConfig(key), K = key[0].toUpperCase() + key.slice(1);
    return `<div class="alert-card ${c.on ? '' : 'off'}" data-key="${key}">
      <label class="check"><input type="checkbox" data-f="on" ${c.on ? 'checked' : ''}> <span>${esc(t('alert' + K))}</span></label>
      <p class="muted small">${esc(t('alert' + K + 'Help'))}</p>
      <p class="muted small">${esc(t('alertNow', { v: alertCurrentValue(key) }))}</p>
      <div class="alert-opts">
        ${key === 'bed' || key === 'lastNap' ? '' : `<select data-f="mode"><option value="auto" ${c.mode === 'auto' ? 'selected' : ''}>${esc(t('alertAuto'))}</option><option value="custom" ${c.mode === 'custom' ? 'selected' : ''}>${esc(t('alertCustom' + (key === 'feed' ? 'Feed' : key === 'nap' ? 'Nap' : 'Wake')))}</option></select>`}
        ${c.mode === 'custom' ? `<input data-f="minutes" type="number" inputmode="numeric" min="5" max="600" value="${c.minutes}" aria-label="${esc(t('alertMinutes'))}">` : ''}
        <select data-f="margin">${MARGINS.map((m) => `<option value="${m}" ${m === c.margin ? 'selected' : ''}>${esc(m ? t('marginBefore', { m }) : t('marginNow'))}</option>`).join('')}</select>
      </div></div>`;
  }).join('');
}
$('#alerts-list').addEventListener('change', async (e) => {
  const card = e.target.closest('.alert-card'), f = e.target.dataset.f; if (!card || !f) return;
  const key = card.dataset.key, c = { ...alertConfig(key) };
  c[f] = f === 'on' ? e.target.checked : f === 'mode' ? e.target.value : +e.target.value;
  await store.saveSettings({ alerts: { [key]: c } });
  settings = { ...settings, alerts: { ...(settings.alerts || {}), [key]: c } }; // show the change at once; the listener confirms it
  scheduleAlerts(); renderSettings(); renderHome();
});
const rng = (a, b) => `${dur(a * MIN)}–${dur(b * MIN)}`;
function renderRefs() {
  const d = ageDays(), me = bandFor(d);
  const rows = BANDS.map((b, i) => {
    const mid = b.upToDays === Infinity ? 450 : Math.round((bandStart(i) + b.upToDays) / 2), sl = sleepRef(mid);
    return `<tr class="${b === me ? 'me' : ''}"><td>${esc(t('refBand' + i))}</td><td>${sl[1]}–${sl[2]} h</td><td>${rng(...b.nap.range)}</td><td>${rng(...b.wake)}</td><td>${b.feed ? rng(...b.feed) : esc(t('refVaries'))}</td></tr>`;
  }).join('');
  $('#refs-body').innerHTML = `<p class="muted small">${esc(t('refsNote'))}</p>
    <table class="tbl"><thead><tr><th>${esc(t('refAge'))}</th><th>${esc(t('refSleep'))}</th><th>${esc(t('refNap'))}</th><th>${esc(t('refWake'))}</th><th>${esc(t('refFeed'))}</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="muted small">${esc(t('refsMore'))}</p>
    <p class="muted small src">${esc(t('refsSources'))}: ${SOURCES.map((x) => `<a href="${x.url}" target="_blank" rel="noopener">${esc(x.name)}</a>`).join(' · ')}</p>`;
}


// ---------- family ----------
// A shared link (?join=CODE) is remembered until the person is signed in and has no family yet.
const urlJoin = new URLSearchParams(location.search).get('join');
if (urlJoin) { localStorage.setItem('joinCode', urlJoin.toUpperCase()); history.replaceState(null, '', location.pathname); }

function showFamilyScreen() {
  hideGate(); $('#app').classList.add('hidden'); $('#login').classList.add('hidden'); $('#welcome').classList.add('hidden'); $('#family').classList.remove('hidden');
  $('#fam-code').value = localStorage.getItem('joinCode') || '';
  famStep(localStorage.getItem('joinCode') ? 'fam-join' : 'fam-new'); // opened from an invitation link: the code is already there
}
function famStep(id) {
  document.querySelectorAll('.wc-s3').forEach((el) => el.classList.toggle('hidden', !handoverOn()));
  for (const s of ['fam-new', 'fam-join', 'fam-invite-step', 'fam-shifts-step']) $('#' + s).classList.toggle('hidden', s !== id);
  $('#fam-error').textContent = ''; $('#join-error').textContent = ''; window.scrollTo(0, 0);
}
$('#btn-has-code').onclick = () => famStep('fam-join');
$('#btn-no-code').onclick = () => { localStorage.removeItem('joinCode'); famStep('fam-new'); };
// one choice per group (how the baby eats, who you are)
const chosen = (box) => box.querySelector('[aria-pressed=true]')?.dataset.v || '';
for (const box of [$('#fam-feed'), $('#fam-role')]) box.onclick = (e) => { const b = e.target.closest('button'); if (b) box.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b)); $('#fam-error').textContent = ''; };
let famWorking = false;
const famBusy = async (fn, next = startApp) => {
  if (famWorking) return; // a double tap must not send the join twice
  famWorking = true;
  $('#fam-error').textContent = ''; $('#join-error').textContent = '';
  try { await fn(); localStorage.removeItem('joinCode'); next(); }
  catch (e) { console.error(e); $('#fam-error').textContent = $('#join-error').textContent = e.code === 'invalid-code' ? t('badCode') : e.code === 'family-full' ? t('famFull') : friendly(e, t); }
  finally { famWorking = false; }
};
$('#btn-create').onclick = () => {
  const role = chosen($('#fam-role')), birth = $('#fam-birth').value, feed = chosen($('#fam-feed'));
  if (!role) { $('#fam-error').textContent = t('wcNeedRole'); return; }
  localStorage.setItem('feed', feed); foodTab = feed === 'm' ? 'bottle' : null;
  famBusy(() => store.createFamily($('#fam-baby').value.trim(), role, birth ? { birthDate: birth } : {}), () => showInviteStep(role));
};
// The family exists from here on: closing the app now simply opens Home next time.
let inviteReady = '';
async function showInviteStep(role) {
  famStep('fam-invite-step');
  $('#wc-code-role').textContent = t(role === 'mama' ? 'wcForPapa' : 'wcForMama');
  $('#wc-care').classList.toggle('hidden', !appConfig.caregivers);
  $('#btn-wc-share').disabled = true;
  try { inviteReady = await store.inviteCode(); $('#wc-code').textContent = inviteReady.replace(/(.{5})(?=.)/g, '$1 '); $('#btn-wc-share').disabled = false; }
  catch (e) { console.error(e); $('#wc-code').textContent = '–'; } // no connection: the code is always in Settings too
}
const afterInvite = () => { if (handoverOn()) showShiftsStep(); else startApp(); };
$('#btn-wc-share').onclick = async () => { await shareInvite(inviteReady); afterInvite(); };
$('#btn-wc-later').onclick = afterInvite;
let shiftDraft = null; // saved only if they say so
function showShiftsStep() { shiftDraft = shifts.DEFAULT; famStep('fam-shifts-step'); shifts.planner($('#wc-shifts'), shiftDraft, (x) => { shiftDraft = x; }); }
$('#btn-shifts-ok').onclick = async () => { await shifts.save(shiftDraft); startApp(); };
$('#btn-shifts-no').onclick = () => startApp();
$('#btn-join').onclick = () => famBusy(() => store.joinFamily($('#fam-code').value));
$('#btn-fam-logout').onclick = $('#btn-join-logout').onclick = () => store.logout();

function renderFamilyPlan() {
  const pl = planInfo; if (!pl) return;
  const days = pl.trialEndsAt ? Math.max(0, Math.ceil((pl.trialEndsAt - Date.now()) / 864e5)) : 0;
  $('#fam-plan').textContent = t('planLabel', { p: t('plan_' + pl.plan) }) + (pl.plan === 'demo' ? ' · ' + t('planDays', { n: days }) : '');
}
// Grandmother / nanny: Home to log, Settings with language and leaving. Parent-only parts are hidden here, and the rules enforce the same limits.
function applyRole() {
  const care = isCare();
  $('#care-field').classList.toggle('hidden', !appConfig.caregivers);
  $('#app').classList.toggle('care', care);
  if (care) {
    $('#care-note').textContent = t('careNote');
    const act = document.querySelector('nav button.active');
    if (act?.classList.contains('parent-only')) document.querySelector('nav [data-view="home"]').click();
  }
}
async function renderCaregivers() {
  const box = $('#care-list'); if (!box) return;
  const cs = (await store.members()).filter((m) => m.role === 'cuidador');
  box.innerHTML = cs.map((m) => `<div class="care-row"><span>${esc(m.name || m.email)}</span><button class="linklike" data-rm="${esc(m.uid)}">${t('careRemove')}</button></div>`).join('');
  box.querySelectorAll('[data-rm]').forEach((b) => b.onclick = async () => {
    const m = cs.find((x) => x.uid === b.dataset.rm);
    if (!m || !confirm(t('careRemoveAsk', { n: m.name || m.email }))) return;
    try { await store.removeCaregiver(m); toast(t('careRemoved')); renderCaregivers(); } catch (e) { console.error(e); toast(friendly(e, t)); }
  });
  $('#btn-care-invite').classList.toggle('hidden', cs.length >= 2);
  $('#btn-care-invite').disabled = false;
}
$('#btn-care-invite').onclick = async () => {
  if (isLocal) return;
  try {
    const code = await store.careCode();
    const text = t('careInviteText', { c: code, u: inviteUrl(location, code) });
    if (await native.shareText(text, t('careSection'))) return;
    if (navigator.share) { try { await navigator.share({ text }); } catch {} }
    else { await navigator.clipboard?.writeText(text); toast(t('inviteCopied')); }
  } catch (e) { console.error(e); toast(friendly(e, t)); }
};
$('#btn-care-leave').onclick = async () => { if (confirm(t('careLeaveAsk'))) { await store.leaveFamily(); location.reload(); } };
// More than one family (a nanny working for two): choose which one is open. Switching reloads the app.
async function renderSwitcher() {
  try {
    const fs = await store.myFamilies();
    $('#fam-switch').classList.toggle('hidden', fs.length < 2);
    if (fs.length < 2) return;
    $('#fam-select').innerHTML = fs.map((f) => `<option value="${esc(f.id)}"${f.current ? ' selected' : ''}>${esc(f.names || '—')}${f.role === 'cuidador' ? ' · ' + esc(t('careRoleTag')) : ''}</option>`).join('');
  } catch (e) { console.error(e); }
}
$('#fam-select').onchange = async (e) => { try { await store.switchFamily(e.target.value); location.reload(); } catch (err) { console.error(err); toast(friendly(err, t)); } };
// An invitation link opened by someone who already has a family: only a caregiver invitation is offered (a parent invitation never moves anyone).
async function offerPendingJoin() {
  const code = localStorage.getItem('joinCode'); if (!code) return;
  localStorage.removeItem('joinCode');
  const inv = await store.peekInvite(code);
  if (!inv || inv.role !== 'cuidador' || inv.familyId === store.familyId() || !confirm(t('careJoinAsk'))) return;
  try { await store.joinFamily(code); } catch (e) { console.error(e); toast(e.code === 'family-full' ? t('famFull') : friendly(e, t)); }
}
async function renderFamily() {
  applyRole();
  if (!isLocal) renderSwitcher();
  if (isLocal) { $('#fam-invite').value = ''; return; }
  if (isCare()) return; // a caregiver sees no family, invite or members
  try {
    renderCaregivers();
    $('#fam-invite').value = await store.inviteCode();
    $('#fam-members').textContent = (await store.members()).map((m) => `${t(m.role === 'mama' ? 'roleMama' : 'rolePapa')}: ${m.name}`).join(' · ');
    // Looking for the old v1 data costs a read, so check once per device and remember a "nothing there" answer.
    let legacy = false;
    if (localStorage.getItem('imported') !== '1' && localStorage.getItem('noLegacy') !== '1') { legacy = await store.hasLegacy(); if (!legacy) localStorage.setItem('noLegacy', '1'); }
    $('#btn-import').classList.toggle('hidden', !legacy);
  } catch (e) { console.error(e); }
}
$('#btn-invite-share').onclick = () => shareInvite($('#fam-invite').value);
async function shareInvite(code) {
  if (!code) return;
  const text = t('inviteText', { c: code, u: inviteUrl(location, code) });
  if (await native.shareText(text, t('famShare'))) return;
  if (navigator.share) { try { await navigator.share({ text }); } catch {} }
  else { await navigator.clipboard?.writeText(text).catch(() => {}); toast(t('inviteCopied')); }
}
$('#btn-import').onclick = async () => { await store.importLegacy(); localStorage.setItem('imported', '1'); $('#btn-import').classList.add('hidden'); toast(t('famImported')); };
$('#btn-leave').onclick = async () => { if (confirm(t('famLeaveAsk'))) { await store.leaveFamily(); location.reload(); } };
$('#btn-delete-account').onclick = $('#btn-gate-delete').onclick = async () => {
  if (!confirm(t('deleteAsk'))) return;
  try { await store.deleteAccount(); location.reload(); } catch (e) { console.error(e); toast(friendly(e, t)); }
};

// ---------- plan, lock and paywall ----------
// Writes need an active plan (rules enforce it too). Locked = read-only: view, export and delete stay possible.
const planActive = (p) => !!p && (p.plan === 'free' || (p.plan === 'demo' && p.trialEndsAt > Date.now()) || (['monthly', 'annual'].includes(p.plan) && (p.planEndsAt || 0) > Date.now()));
let maintenance = false; // config/app.readOnly: emergency stop for every write
const isLocked = () => !isLocal && (maintenance || (!!planInfo && !planActive(planInfo)));
function renderLock() {
  const locked = isLocked();
  $('#lock-banner').classList.toggle('hidden', !locked);
  if (locked) $('#lock-text').textContent = t(maintenance ? 'lockMaint' : isCare() ? 'lockCare' : planInfo.plan === 'demo' ? 'lockDemoEnded' : 'lockPlanEnded');
  $('#btn-plans').classList.toggle('hidden', maintenance);
  renderGate();
}
const storeName = () => (purchases.platform() === 'ios' ? t('storeApple') : t('storeGoogle'));
// Fills `box` with the subscription options (or the "buy it in the app" note on the web). `onDone` runs after a purchase or restore.
// `head` (optional) = { title, text } elements of the full-screen gate; they follow the free-trial eligibility too.
async function fillPaywall(box, onDone, head) {
  const manage = appConfig.storeLinks[purchases.platform() === 'ios' ? 'ios' : 'android'];
  const legal = `<p class="muted small center"><a href="terms.html">${t('termsLink')}</a> · <a href="privacy.html">${t('privacyLink')}</a></p>`;
  if (!purchases.canBuy()) { box.innerHTML = `<p class="muted center">${t('payWebOnly')}</p>${legal}`; return; }
  const first = (() => { const d = new Date(); d.setMonth(d.getMonth() + 1); return d; })().toLocaleDateString(getLang(), { day: 'numeric', month: 'long', year: 'numeric' });
  box.innerHTML = `<p class="pay-today hidden" id="pay-top"></p><div id="pay-opts"><p class="muted center">…</p></div>
    <button class="primary pay-cta hidden" id="pay-cta"></button><p class="muted center small hidden" id="pay-sum"></p>
    <p class="muted center small hidden" id="pay-renew"></p>
    <div class="pay-secondary"><button class="linklike" id="pay-restore">${t('payRestore')}</button> · <a href="${manage}" target="_blank" rel="noopener">${t('payManage')}</a></div>${legal}`;
  box.querySelector('#pay-restore').onclick = async () => { try { await purchases.restore(); toast(t('payThanks')); onDone?.(); } catch (e) { toast(t('payFail')); } };
  let pk = [], used = false;
  try { await purchases.setup(store.familyId()); pk = await purchases.packages(); } catch (e) { console.error(e); }
  try { used = await store.trialUsed(); } catch { used = false; }
  const opts = box.querySelector('#pay-opts');
  if (!pk.length) { opts.innerHTML = `<p class="muted center">${t('payNone')}</p>`; return; }
  pk.sort((a, b) => (a.kind === 'annual') - (b.kind === 'annual'));
  let sel = Math.max(0, pk.findIndex((p) => p.kind === 'monthly')); // monthly starts selected: the trial rolls into the monthly plan unless the person picks yearly
  const cta = box.querySelector('#pay-cta'), sum = box.querySelector('#pay-sum'), top = box.querySelector('#pay-top'), renew = box.querySelector('#pay-renew');
  const per = (p) => t(p.kind === 'annual' ? 'payPerYear' : 'payPerMonth');
  // One free trial per person: the server remembers it (used) and the store reports eligibility (p.trial). No trial left = say the real price, no "7 days" wording.
  const draw = () => {
    const p = pk[sel], trial = !used && p.trial;
    opts.innerHTML = pk.map((q, i) => `<button class="plan-opt${i === sel ? ' on' : ''}" data-i="${i}" role="radio" aria-checked="${i === sel}"><span>${t(q.kind === 'annual' ? 'payAnnual' : 'payMonthly')}${q.kind === 'annual' ? `<small>${t('paySave')}</small>` : ''}</span><b>${esc(q.price)} <small>${per(q)}</small></b></button>`).join('');
    opts.querySelectorAll('[data-i]').forEach((el) => el.onclick = () => { sel = +el.dataset.i; draw(); });
    top.innerHTML = trial ? `<b>${t('payToday')}</b><br>${t('payFirst', { d: first, price: p.price, per: per(p) })}` : `<b>${t('payNoTrialTitle')}</b><br>${t('payNoTrial', { price: p.price, per: per(p) })}`;
    cta.textContent = trial ? t('payCta') : t('payCtaNow', { price: p.price });
    sum.textContent = trial ? t('payThen', { d: first, price: p.price, per: per(p) }) : t('payNowSum');
    renew.textContent = trial ? t('payRenew', { s: storeName(), d: first }) : t('payRenewNow', { s: storeName() });
    for (const el of [top, cta, sum, renew]) el.classList.remove('hidden');
    if (head) { head.title.textContent = t(trial ? 'gateTitle' : 'gateTitleNoTrial'); head.text.textContent = t(trial ? 'gateBenefit' : 'gateBenefitNoTrial'); }
  };
  draw();
  cta.onclick = async () => {
    cta.disabled = true;
    try { if (await purchases.buy(pk[sel])) { toast(t('payThanks')); onDone?.(); } } catch (e) { console.error(e); toast(t('payFail')); }
    cta.disabled = false;
  };
}
function openPaywall() {
  openSheet(`<h3>${t('payTitle')}</h3><div id="pay-box"></div>`, (sh) => fillPaywall(sh.querySelector('#pay-box'), closeSheet));
}
// A brand-new family has not subscribed yet: the app stays behind this screen until the store purchase (7 days free) is confirmed.
// The server (RevenueCat webhook) flips the plan; the live plan listener then lifts the gate.
const gated = () => !isLocal && !maintenance && !isCare() && planInfo?.plan === 'pending';
let gateShown = false;
function renderGate() {
  const on = gated();
  $('#gate').classList.toggle('hidden', !on);
  if (on) $('#app').classList.add('hidden'); else if (gateShown) $('#app').classList.remove('hidden');
  if (on && !gateShown) {
    $('#gate-text').textContent = t(purchases.canBuy() ? 'gateBenefit' : 'gateWeb');
    fillPaywall($('#gate-body'), () => { $('#gate-text').textContent = t('gateWaiting'); }, { title: $('#gate h1'), text: $('#gate-text') });
  }
  gateShown = on;
}
$('#btn-gate-logout').onclick = () => store.logout();
const hideGate = () => { gateShown = false; planInfo = null; $('#gate').classList.add('hidden'); };
$('#btn-plans').onclick = openPaywall; $('#btn-plans2').onclick = openPaywall;

// ---------- export, help, updates ----------
// A leading = + - @ would run as a formula when the file is opened in a spreadsheet, so neutralise it.
const csvCell = (v) => { let x = String(v ?? ''); if (/^[=+\-@\t\r]/.test(x)) x = "'" + x; return `"${x.replace(/"/g, '""')}"`; };
$('#btn-export').onclick = () => exportCsv();
async function exportCsv() {
  const all = await store.allEvents();
  const kids = Object.fromEntries(babies.map((b) => [b.id, b.name]));
  const rows = [['date', 'time', 'type', 'end', 'minutes', 'ml', 'side', 'kind', 'how', 'by', 'child']];
  for (const e of all.slice().reverse()) {
    const d = new Date(e.start), pad = (n) => String(n).padStart(2, '0');
    rows.push([`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, `${pad(d.getHours())}:${pad(d.getMinutes())}`, e.type, e.end && e.end !== e.start ? new Date(e.end).toISOString() : '', e.type === 'screen' ? e.mins : e.end && e.end !== e.start ? Math.round((e.end - e.start) / 60000) : '', e.ml ?? '', e.side ?? '', e.kind ?? '', e.how ?? '', e.by ?? '', kids[store.babyId] || settings.babyName || '']);
  }
  const csv = rows.map((r) => r.map(csvCell).join(',')).join('\n');
  if (await native.shareText(csv, 'cobijito.csv')) return; // the app has no download folder: hand the text to the share sheet
  const file = new File([csv], 'cobijito.csv', { type: 'text/csv' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = 'cobijito.csv'; a.click(); toast(t('exportDone'));
}
if (appConfig.supportEmail) { const a = $('#link-support'); a.href = 'mailto:' + appConfig.supportEmail; a.classList.remove('hidden'); }
$('#link-manage').href = appConfig.storeLinks[purchases.platform() === 'ios' ? 'ios' : 'android'];
// Old builds of the store app can be told to update (config/app.minBuild in Firestore, written from the console).
async function checkMinBuild() {
  if (isLocal) return;
  const c = await store.controls();
  maintenance = c.readOnly === true; renderLock();
  if (appConfig.appBuild && (c.minBuild || 0) > appConfig.appBuild) { $('#app').classList.add('hidden'); $('#family').classList.add('hidden'); $('#update-screen').classList.remove('hidden'); }
}

// When the other parent logs something (not backdated, not mine), say so for a few seconds so nobody logs it twice.
let seenIds = null;
function noticePartner(evs) {
  const ids = new Set(evs.map((e) => e.id));
  if (seenIds) for (const e of evs) {
    if (seenIds.has(e.id) || !e.by || e.by === store.user?.name || Date.now() - e.start > 10 * MIN) continue;
    const what = e.type === 'diaper' ? `${t('diaper')} · ${t(e.kind)}` : e.type === 'sleep' ? t('sleep') : e.type === 'screen' ? t('screen') : e.type === 'daily' ? e.item : foodLabel(e);
    toast(t('partnerLogged', { n: e.by, x: what }), null, 5000);
  }
  seenIds = ids;
}
// Quick actions: the installed web app's icon menu (manifest shortcuts, ?quick=...) and the Android launcher shortcuts both land here.
let pendingQuick = new URLSearchParams(location.search).get('quick');
const QUICK = {
  'diaper-pee': () => act(() => addU({ type: 'diaper', kind: 'pee', start: Date.now(), end: Date.now() }), `${t('diaper')} · ${t('pee')}`),
  diaper: () => onDiaper(), sleep: () => onSleep(), nursing: () => onFood('nursing'), bottle: () => onFood('bottle'),
};
async function flushQuick() {
  if (native.isNative()) { const n = await native.takeQuick(); if (n) pendingQuick = n; }
  if (!pendingQuick || $('#app').classList.contains('hidden')) return;
  const q = pendingQuick; pendingQuick = null;
  if (location.search.includes('quick=')) history.replaceState(null, '', location.pathname);
  QUICK[q]?.();
}
window.__quickNative = flushQuick;
let unsubSet = null, unsubBabies = null, unsubPlan = null, unsubHealth = null;
function openBaby() { rw = null; rwFailed = false; older = []; noMore = false; // (re)load everything for the selected child: Home, History and Resumen all read from these two streams
  unsubSet?.(); unsub?.(); unsubHealth?.(); unsubHealth = null; events = []; settings = {}; health.setRecords([]);
  if (healthOn()) unsubHealth = store.subscribeHealth((rs) => health.setRecords(rs), (e) => console.warn('health', e.code)); // quiet if the rules are not live yet
  unsubSet = store.subscribeSettings((s) => { const was = settings.sex; settings = s; setSex(s.sex); if (was !== s.sex) applyStatic(); render(); renderSettings(); });
  seenIds = null;
  unsub = store.subscribe((evs) => { events = evs; noticePartner(evs); render(); }, (err) => {
    console.error(err);
    if (err.code === 'permission-denied') { $('#login-error').textContent = t('notAllowed'); store.logout(); }
  });
  renderBabySwitch(); render(); renderSettings();
  setTimeout(flushQuick, 700);
}
function renderBabySwitch() {
  const sel = $('#baby-select');
  sel.classList.toggle('hidden', babies.length < 2);
  sel.innerHTML = babies.map((b) => `<option value="${b.id}">${(b.name || t('addName')).replace(/</g, '&lt;')}</option>`).join('');
  sel.value = store.babyId;
  $('#baby-name').classList.toggle('hidden', babies.length > 1);
}
$('#baby-select').onchange = (e) => { store.setBaby(e.target.value); openBaby(); };
$('#btn-new-baby').onclick = () => openAddBaby();
$('#btn-delete-baby').onclick = () => openDeleteBaby();

// ---------- babies (Settings) ----------
// One card per child; the highlighted one is the active child that Home, History and the per-child settings below act on.
let babyInfos = {}; // id -> settings of that child (birth date, sex), read once per list change for the cards
async function loadBabyInfos() {
  const list = babies.slice();
  const infos = await Promise.all(list.map((b) => store.babyInfo(b.id).catch(() => ({}))));
  babyInfos = Object.fromEntries(list.map((b, i) => [b.id, infos[i]]));
  renderBabyList();
}
function renderBabyList() {
  const box = $('#baby-list');
  box.innerHTML = babies.map((b) => {
    const on = b.id === store.babyId, info = on ? settings : babyInfos[b.id] || {};
    const d = ageDays(info.birthDate), name = on ? settings.babyName ?? b.name : b.name;
    return `<button class="baby-card${on ? ' on' : ''}" data-id="${esc(b.id)}"><span class="avatar baby-av" data-sex="${info.sex === 'boy' ? 'boy' : 'girl'}"></span>
      <span class="baby-card-main"><b>${esc(name || t('babyNoName'))}</b><small>${d == null ? t('babyNoBirth') : ageLabel(d)}</small></span>
      <span class="pill${on ? ' on' : ''}">${on ? t('babyActive') : t('babyUse')}</span></button>`;
  }).join('');
  box.querySelectorAll('.baby-av').forEach((el) => renderAvatar(el, [], t, undefined, el.dataset.sex));
}
$('#baby-list').onclick = (ev) => {
  const c = ev.target.closest('.baby-card'); if (!c || c.dataset.id === store.babyId) return;
  store.setBaby(c.dataset.id); openBaby();
};
function openAddBaby() {
  if (babies.length >= MAX_BABIES) { toast(t('babyLimit', { n: MAX_BABIES })); return; }
  openSheet(`<h3>${t('addBabyTitle')}</h3>
    <label class="field"><span>${t('babyName')}</span><input id="nb-name" type="text" maxlength="30"></label>
    <label class="field"><span>${t('sexLabel')}</span><select id="nb-sex"><option value="girl">${t('sexGirl')}</option><option value="boy">${t('sexBoy')}</option></select></label>
    <label class="field"><span>${t('birthDate')}</span><input id="nb-birth" type="date"></label>
    <p class="error" id="nb-err"></p>
    <div class="sheet-actions"><button class="ghost" id="nb-cancel">${t('cancel')}</button><button class="primary" id="nb-save">${t('addBabySave')}</button></div>`, (sh) => {
    sh.querySelector('#nb-cancel').onclick = () => closeSheet();
    sh.querySelector('#nb-save').onclick = async () => {
      const name = sh.querySelector('#nb-name').value.trim();
      if (!name) { sh.querySelector('#nb-err').textContent = t('babyNameNeeded'); return; }
      const extra = { sex: sh.querySelector('#nb-sex').value }; const bd = sh.querySelector('#nb-birth').value; if (bd) extra.birthDate = bd;
      sh.querySelector('#nb-save').disabled = true;
      try { const id = await store.addBaby(name, extra); closeSheet(); store.setBaby(id); openBaby(); toast(t('babyAdded', { n: name })); }
      catch (e) { console.error(e); sh.querySelector('#nb-save').disabled = false; sh.querySelector('#nb-err').textContent = t('babyAddFail'); }
    };
    sh.querySelector('#nb-name').focus();
  });
}
// Deleting needs a strong confirmation: the child's name typed in, and a chance to export first. The last child can't be removed.
async function openDeleteBaby() {
  const name = settings.babyName || '', shown = name || t('babyNoName');
  if (babies.length < 2) {
    openSheet(`<h3>${t('delOnlyTitle', { n: shown })}</h3><p class="muted">${t('delOnlyBody')}</p>
      <div class="sheet-actions"><button class="ghost" id="do-close">${t('cancel')}</button><button class="primary" id="do-add">${t('babyAddBtn')}</button></div>`, (sh) => {
      sh.querySelector('#do-close').onclick = () => closeSheet();
      sh.querySelector('#do-add').onclick = () => { closeSheet(); setTimeout(openAddBaby, 50); };
    });
    return;
  }
  const id = store.babyId, others = babies.filter((b) => b.id !== id);
  const count = (await store.allEvents().catch(() => [])).length, word = name || t('delWord');
  openSheet(`<h3>${t('delBabyTitle', { n: shown })}</h3>
    <p class="muted">${t('delBabyBody', { c: count, n: shown })}</p>
    <button class="ghost wide" id="dd-export">${t('delBabyExport')}</button>
    <label class="field"><span>${t('delBabyType', { w: esc(word) })}</span><input id="dd-word" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
    <p class="error" id="dd-err"></p>
    <div class="sheet-actions"><button class="ghost" id="dd-cancel">${t('cancel')}</button><button class="danger" id="dd-go" disabled>${t('delBabyConfirm')}</button></div>`, (sh) => {
    const inp = sh.querySelector('#dd-word'), go = sh.querySelector('#dd-go');
    inp.oninput = () => { go.disabled = inp.value.trim().toLowerCase() !== word.toLowerCase(); };
    sh.querySelector('#dd-cancel').onclick = () => closeSheet();
    sh.querySelector('#dd-export').onclick = () => exportCsv();
    go.onclick = async () => {
      go.disabled = true; inp.disabled = true; go.textContent = t('delBabyBusy');
      try {
        store.setBaby(others[0].id); openBaby(); // leave the child first so nothing keeps listening to what is being removed
        await store.deleteBaby(id);
        closeSheet(); toast(t('delBabyDone', { n: shown }));
      } catch (e) {
        console.error(e); store.setBaby(id); openBaby(); // couldn't finish: go back to the child still being deleted
        go.textContent = t('delBabyConfirm'); inp.disabled = false; go.disabled = false; sh.querySelector('#dd-err').textContent = t('delBabyFail');
      }
    };
  });
}
function startApp() {
  $('#welcome').classList.add('hidden'); $('#login').classList.add('hidden'); $('#family').classList.add('hidden'); $('#app').classList.remove('hidden');
  renderFamily(); checkMinBuild();
  if (!store._guarded) { const o = store.saveSettings.bind(store); store.saveSettings = (x) => (isLocked() ? (toast(t('lockedToast')), Promise.resolve()) : o(x)); store._guarded = true; }
  purchases.setup(store.familyId()).catch(() => {});
  unsubPlan?.(); unsubPlan = store.subscribePlan((p) => { planInfo = p; renderLock(); renderFamilyPlan(); });
  unsubBabies?.(); unsubBabies = store.subscribeBabies((bs) => { babies = bs; renderBabySwitch(); renderHeaderName(); renderBabyList(); loadBabyInfos(); });
  shifts.start(); openBaby();
}
function renderHeaderName() { $('#baby-name').textContent = settings.babyName || t('addName'); $('#baby-name').classList.toggle('hidden', babies.length > 1); }

// ---------- boot ----------
// Signed out: the welcome is for people who have never been here. Anyone who used the app on this device goes straight to the sign-in.
const usedBefore = () => !!localStorage.getItem('welcomed') || !!localStorage.getItem('consentPending') || Object.keys(localStorage).some((k) => k.startsWith('bid:'));
function showSignIn() { const first = !usedBefore(); $('#wc-text').dataset.i18n = handoverOn() ? 'wcTextShifts' : 'wcText'; $('#wc-text').textContent = t($('#wc-text').dataset.i18n); $('#welcome').classList.toggle('hidden', !first); $('#login').classList.toggle('hidden', first); }
$('#btn-start').onclick = $('#btn-have-account').onclick = () => { localStorage.setItem('welcomed', '1'); showSignIn(); window.scrollTo(0, 0); };
// The first screen shows only a moon. If the store or the sign-in never answers (slow network, blocked Firebase), say so and offer a retry instead of waiting forever. Local data is never touched.
let bootTimer = null;
function hideBoot() { clearTimeout(bootTimer); $('#boot').classList.add('hidden'); }
function bootStuck() { if ($('#boot').classList.contains('hidden')) return; $('#boot-msg').classList.remove('hidden'); $('#btn-boot-retry').classList.remove('hidden'); }
async function boot() {
  applyStatic();
  $('#btn-boot-retry').onclick = () => location.reload();
  bootTimer = setTimeout(bootStuck, 8000);
  try { store = await createStore(); } catch (e) { console.error(e); bootStuck(); return; }
  store.onSync((ok) => { $('#sync').classList.toggle('pending', !ok); renderSync(); });
  store.onAuth(async (user) => {
    clearTimeout(bootTimer); if (user) bootTimer = setTimeout(bootStuck, 15000); // signed in: the family lookup below must hide the boot screen soon
    else hideBoot();
    unsub?.(); unsub = null; unsubSet?.(); unsubSet = null; unsubBabies?.(); unsubBabies = null; unsubPlan?.(); unsubPlan = null; shifts.stop();
    if (!user) { hideGate(); $('#app').classList.add('hidden'); $('#family').classList.add('hidden'); showSignIn(); return; }
    if (!user.verified) { // password account that has not confirmed its email yet
      $('#login').classList.add('hidden'); $('#welcome').classList.add('hidden'); $('#app').classList.add('hidden'); $('#verify').classList.remove('hidden'); hideBoot(); return;
    }
    $('#verify').classList.add('hidden');
    if (localStorage.getItem('consentPending')) { store.saveConsent().then(() => localStorage.removeItem('consentPending')).catch(() => {}); }
    let fam;
    try { fam = await store.loadFamily(); }
    catch (e) { console.error(e); hideBoot(); $('#login-error').textContent = friendly(e, t); store.logout(); return; }
    if (!fam) showFamilyScreen(); else { await offerPendingJoin(); startApp(); }
    hideBoot();
  });
  setInterval(renderHome, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) renderHome(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  watchForUpdates();
  pullToRefresh();
}
// ---------- updates ----------
// Each deploy writes a new version.txt. When it changes, reload (unless a panel is open). Data itself is live, this is only for app updates.
async function fetchVersion() {
  try { return (await (await fetch('version.txt', { cache: 'no-store' })).text()).trim(); } catch { return null; }
}
async function watchForUpdates() {
  const mine = appConfig.webVersion; // the version of the code that is actually running (not whatever version.txt says now)
  if (!mine || mine === 'dev') return; // local runs and the store apps (their files are bundled, only a store release updates them)
  const check = async () => {
    const v = await fetchVersion();
    if (!v || v === mine || !$('#sheet').classList.contains('hidden')) return;
    if (sessionStorage.getItem('bt-reloaded') === v) return; // already tried for this version: never loop
    sessionStorage.setItem('bt-reloaded', v);
    location.reload();
  };
  check(); // right away: the app may have been opened from an old copy
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  setInterval(check, 2 * MIN);
}

// Installed apps on iPhone have no pull-to-refresh, so add a simple one.
function pullToRefresh() {
  let y0 = null;
  window.addEventListener('touchstart', (e) => { y0 = window.scrollY <= 0 && $('#sheet').classList.contains('hidden') ? e.touches[0].clientY : null; }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    const d = e.touches[0].clientY - y0;
    document.body.style.transform = d > 12 ? `translateY(${Math.min(d / 3, 60)}px)` : '';
    document.body.classList.toggle('pulling', d > 150);
  }, { passive: true });
  window.addEventListener('touchcancel', () => { document.body.style.transform = ''; document.body.classList.remove('pulling'); y0 = null; }, { passive: true });
  window.addEventListener('touchend', () => {
    const go = document.body.classList.contains('pulling');
    document.body.style.transform = ''; document.body.classList.remove('pulling'); y0 = null;
    if (go) location.reload();
  });
}

boot();
