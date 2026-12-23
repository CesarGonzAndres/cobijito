// "A real parent with one hand" test. Everything here is done with finger taps on a phone-sized screen, local mode only (no Firebase).
// Smoke part: every screen opens, nothing throws, nothing overflows. Journey part: the things a parent does at 3am, counted in taps.
// Usage: node tests/e2e-journeys.mjs [--shots dir]     (set CHROMIUM_PATH if Playwright's own browser is not installed)
import { serveLocal, launch, phone, reporter } from './lib/harness.mjs';
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const srv = serveLocal('journeys'); const b = await launch(); const { ok, done } = reporter();
// third-party scripts (error reporting) are blocked in CI and in some networks: that is not an app failure
const real = (arr) => arr.filter((x) => !/sentry|ERR_TUNNEL|ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(x));
const taps = { n: 0 }; const tap = async (p, sel) => { await p.tap(sel); taps.n++; await p.waitForTimeout(120); };
const text = (p, sel) => p.textContent(sel);

// ---------- SMOKE: every screen, several screen sizes ----------
for (const [w, h] of [[360, 640], [390, 780], [768, 1024], [1280, 800]]) {
  const { page: p, problems } = await phone(b, { w, h, shots: shots && `${shots}/smoke-${w}` });
  await p.goto(srv.url); await p.waitForTimeout(600);
  ok(`[${w}px] app opens`, await p.isVisible('#app'));
  for (const v of ['history', 'summary', 'settings', 'home']) {
    await p.tap(`nav [data-view=${v}]`); await p.waitForTimeout(250);
    ok(`[${w}px] ${v}: shown and nothing sticks out sideways`, await p.isVisible(`#view-${v}`) && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  ok(`[${w}px] no errors`, real(problems).length === 0, real(problems).join(' | '));
  await p.context().close();
}

// ---------- JOURNEY: 3am, one hand, phone 390x780 ----------
const { page: p, problems, shot } = await phone(b, { shots });
await p.goto(srv.url); await p.waitForTimeout(700);
const H = 780;

// reach: the three main tiles must sit where a thumb of the hand holding the phone arrives (lower ~72% of the screen)
for (const ty of ['sleep', 'food', 'diaper']) { const bx = await p.locator(`.tile[data-type=${ty}]`).boundingBox(); ok(`tile ${ty} is easy to reach (top at ${Math.round(bx.y)}px of ${H})`, bx.y + bx.height / 2 > H * 0.28); }
// size: everything tappable is at least 44px
const small = async (scope) => p.evaluate((sc) => [...document.querySelectorAll(`${sc} button, ${sc} a, ${sc} select, ${sc} input:not([type=checkbox])`)].filter((e) => e.offsetParent && !e.closest('.hidden')).map((e) => { const r = e.getBoundingClientRect(); return { n: (e.id || e.className || e.tagName) + ':' + (e.textContent || '').trim().slice(0, 14), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((x) => x.h < 40 || x.w < 40), scope);
const sm0 = await small('nav'); ok('bottom bar buttons are big enough', sm0.length === 0, JSON.stringify(sm0));

// every button and field has a name a screen reader (or a tired parent reading a label) can use
const unnamed = await p.evaluate(() => [...document.querySelectorAll('#app button, #app select, #app input')].filter((e) => e.offsetParent && !e.closest('.hidden')).filter((e) => !(e.getAttribute('aria-label') || e.textContent.trim() || e.labels?.length || e.placeholder || e.title)).map((e) => e.id || e.className));
ok('every visible control has a name', unnamed.length === 0, unnamed.join(','));

// 1) diaper: 2 taps
taps.n = 0; await tap(p, '.tile[data-type=diaper]'); await tap(p, '[data-k=pee]');
ok('diaper logged in 2 taps and the tile shows it', taps.n === 2 && /Pipí|Pee/i.test(await text(p, '#diaper-sub')), await text(p, '#diaper-sub'));
const t1 = await p.locator('#toast').boundingBox(); await shot('j1-after-diaper');
ok(`undo button is within thumb reach (y=${Math.round(t1?.y)})`, !!t1 && t1.y > H * 0.5);
await tap(p, '#undo'); ok('undo removes the diaper', /sin registros|no entries|sem registros/i.test(await text(p, '#diaper-sub')) || (await text(p, '#diaper-count')) === '');

// 2) sleep: start (2 taps), see it on home, stop (2 taps), awake counter appears
taps.n = 0; await tap(p, '.tile[data-type=sleep]'); await tap(p, '[data-m="0"]');
ok('sleep started in 2 taps', taps.n === 2); await shot('j2-sleeping');
ok('home says she is sleeping', /Durmiendo|Sleeping/i.test(await text(p, '.hero')));
await p.reload(); await p.waitForTimeout(600);
ok('sleep survives closing and reopening the app', /Durmiendo|Sleeping/i.test(await text(p, '.hero')));
await tap(p, '.tile[data-type=sleep]'); await tap(p, '[data-m="0"]');
ok('wake up: hero stops saying sleeping', !/Durmiendo|Sleeping/i.test(await text(p, '#hero-label')), await text(p, '#hero-label'));
ok('wake up: tile goes back to "tap when she falls asleep"', /duerma|asleep/i.test(await text(p, '#sleep-sub')), await text(p, '#sleep-sub'));

// 3) feeding at 3am: breast side timer, switch side, stop
await tap(p, '.tile[data-type=food]'); await tap(p, '[data-side="L"]'); await shot('j3-nursing');
await tap(p, '.tile[data-type=food]'); ok('open nursing timer shows a running clock', /\d/.test(await text(p, '#nt')));
await tap(p, '#ns'); await tap(p, '.tile[data-type=food]'); await tap(p, '#nx');
ok('nursing stopped, last feed shows on tile', /Pecho|Breast|seio/i.test(await text(p, '#food-sub')), await text(p, '#food-sub'));

// 4) bottle in 2 taps, and "repeat last" next time in 2 taps
await tap(p, '.tile[data-type=food]'); await tap(p, '[data-tab=bottle]'); await tap(p, '[data-ml="120"]');
ok('bottle 120 ml shows on tile', /120/.test(await text(p, '#food-sub')), await text(p, '#food-sub'));
taps.n = 0; await tap(p, '.tile[data-type=food]'); await tap(p, '#repeat');
ok('"repeat last" logs the same bottle in 2 taps', taps.n === 2 && (await p.locator('#recent-list .row, #recent-list > *').count()) >= 1);
const sheetBtn = await (async () => { await tap(p, '.tile[data-type=food]'); const r = await small('#sheet'); await p.tap('#sheet-backdrop', { position: { x: 20, y: 20 } }); await p.waitForTimeout(300); return r; })();
ok('food sheet: all buttons and fields big enough', sheetBtn.length === 0, JSON.stringify(sheetBtn));

// 5) Android back button closes a sheet instead of leaving the app
await tap(p, '.tile[data-type=diaper]'); await p.goBack(); await p.waitForTimeout(300);
ok('back closes the sheet, app stays', await p.isHidden('#sheet') && await p.isVisible('#app'));
await p.tap('#sheet-backdrop').catch(() => {});

// 6) a mistake: fix the entry from history
await tap(p, 'nav [data-view=history]'); await p.waitForTimeout(200);
const rows = await p.locator('#history-list .row').count(); ok('history lists what was logged', rows >= 3, String(rows));
await shot('j6-history');
await p.locator('#history-list .row:not(.wake)').first().tap(); await p.waitForTimeout(300);
ok('tapping an entry opens the editor', await p.isVisible('#sheet #ev'));
await p.tap('#ed'); await p.waitForTimeout(300);
ok('deleting from the editor works and can be undone', await p.isVisible('#undo')); await p.tap('#undo'); await p.waitForTimeout(300);

// 7) summary and settings open with data; language switch changes the screen
await tap(p, 'nav [data-view=summary]'); await shot('j7-summary'); await p.tap('#period [data-p=day]'); await p.waitForTimeout(250);
ok('today summary has content', (await text(p, '#summary-body')).trim().length > 40);
await tap(p, 'nav [data-view=settings]'); await p.selectOption('#set-lang', 'en'); await p.waitForTimeout(300);
ok('English applies everywhere, including the html lang', (await text(p, '#view-settings h2')) === 'Settings' && (await p.evaluate(() => document.documentElement.lang)) === 'en');
await shot('j7-settings'); await tap(p, 'nav [data-view=home]');
ok('home is in English too', /Sleep/.test(await text(p, '#sleep-title')), await text(p, '#sleep-title'));

// 8) no internet: the installed app still opens
await p.context().setOffline(true); await p.reload(); await p.waitForTimeout(800);
ok('works with no connection (data is on the phone)', await p.isVisible('#app'));
await p.context().setOffline(false);

// 9) glanceable home: "how long ago" is the big number, last poo and today's ml are visible, running feed shows its time
{
  const { page: q, problems: pr } = await phone(b, { shots });
  await q.goto(srv.url);
  await q.evaluate(() => { const H = 3600e3, n = Date.now(), t0 = new Date().setHours(0, 0, 0, 0), ev = [
    { type: 'diaper', kind: 'poo', start: n - 6 * H, end: n - 6 * H }, { type: 'diaper', kind: 'pee', start: n - 1 * H, end: n - 1 * H },
    { type: 'bottle', ml: 90, start: Math.max(n - 0.5 * H, t0 + 1000), end: Math.max(n - 0.5 * H, t0 + 1000) }, { type: 'bottle', ml: 120, start: Math.max(n - 0.2 * H, t0 + 2000), end: Math.max(n - 0.2 * H, t0 + 2000) }]
    .sort((x, y) => y.start - x.start).map((e, i) => ({ id: 'e' + i, ...e }));
    localStorage.setItem('bt-events', JSON.stringify(ev)); });
  await q.reload(); await q.waitForTimeout(700);
  ok('diaper tile: big text is how long ago', /1h|hace|ago/i.test(await text(q, '#diaper-time')), await text(q, '#diaper-time'));
  ok('diaper tile: last poo is shown even though the last diaper was pee', /caca|poo/i.test(await text(q, '#diaper-sub')), await text(q, '#diaper-sub'));
  ok('food tile: total ml of today', /210/.test(await text(q, '#food-sub')), await text(q, '#food-sub'));
  await q.tap('.tile[data-type=food]'); await q.tap('[data-tab=nursing]'); await q.tap('[data-side="R"]'); await q.waitForTimeout(400);
  ok('breastfeeding in progress: the tile itself shows the running time', /<1m|\d+m/.test(await text(q, '#food-time')) && /Derecho|Right|Direito/.test(await text(q, '#food-sub')), await text(q, '#food-time') + ' / ' + await text(q, '#food-sub'));
  await q.screenshot({ path: shots ? `${shots}/j9-glance.png` : undefined }).catch(() => {});
  ok('no errors on glance home', real(pr).length === 0, real(pr).join(' | '));
  await q.context().close();
}

// 10) polish: no overlaps, readable banner, consistent tiles, understandable status dot (phone, narrow phone, desktop)
for (const [w, h] of [[360, 740], [390, 780], [1280, 800]]) {
  const { page: q, problems: pr, shot: sh } = await phone(b, { w, h, shots: shots && `${shots}/polish-${w}` });
  await q.goto(srv.url);
  await q.evaluate(() => { const H = 3600e3, n = Date.now(), ev = [
    { type: 'sleep', start: n - 4.2 * H, end: n - 1.5 * H }, { type: 'diaper', kind: 'pee', start: n - 4.7 * H, end: n - 4.7 * H },
    { type: 'diaper', kind: 'poo', start: n - 30 * H, end: n - 30 * H }, { type: 'bottle', ml: 180, start: n - 4.7 * H, end: n - 4.7 * H }]
    .sort((x, y) => y.start - x.start).map((e, i) => ({ id: 'e' + i, ...e }));
    localStorage.setItem('bt-events', JSON.stringify(ev)); localStorage.setItem('bt-settings', JSON.stringify({ babyName: 'Marcela Alejandra', birthDate: new Date(Date.now() - 80 * 86400e3).toISOString().slice(0, 10) })); });
  await q.reload(); await q.waitForTimeout(800); await sh('home');
  const box = async (sel) => q.locator(sel).boundingBox();
  const nap = await box('#nap');
  if (nap) ok(`[${w}px] nap banner is a compact card (height ${Math.round(nap.height)}px)`, nap.height <= 76 && nap.width <= w - 20, JSON.stringify(nap));
  const hs = []; for (const ty of ['sleep', 'food', 'diaper']) hs.push((await box(`.tile[data-type=${ty}]`)).height);
  ok(`[${w}px] food and diaper tiles share a row with similar height (${hs.map(Math.round)})`, Math.abs(hs[1] - hs[2]) <= 28);
  ok(`[${w}px] sleep tile also shows how long (not an empty card)`, /\d/.test(await text(q, '#sleep-time')), await text(q, '#sleep-time'));
  await q.evaluate(() => scrollTo(0, 99999)); await q.waitForTimeout(200);
  const lastBottom = await q.evaluate(() => { const els = [...document.querySelectorAll('#view-home > *:not(.hidden)')]; return Math.max(...els.map((e) => e.getBoundingClientRect().bottom)); });
  const navTop = (await box('nav')).y;
  ok(`[${w}px] scrolled to the end, nothing hides behind the bottom bar (${Math.round(lastBottom)} <= ${Math.round(navTop)})`, lastBottom <= navTop + 1);
  const nb = await box('nav'), ab = await box('nav button.active');
  ok(`[${w}px] active tab stays inside the bar`, ab.y >= nb.y - 1 && ab.y + ab.height <= nb.y + nb.height + 1 && ab.x >= nb.x - 1 && ab.x + ab.width <= nb.x + nb.width + 1);
  ok(`[${w}px] status dot explains itself`, (await q.getAttribute('#sync', 'title')) !== '' && /Sincronizado|Synced/.test(await q.getAttribute('#sync', 'title')), String(await q.getAttribute('#sync', 'title')));
  ok(`[${w}px] header fits (long name does not push things out)`, await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  ok(`[${w}px] no errors`, real(pr).length === 0, real(pr).join(' | '));
  await q.context().close();
}

// 11) the other parent logs something on their phone: this phone says so (two tabs of one browser = two phones in local mode)
{
  const { page: q, ctx, problems: pr } = await phone(b, { shots });
  await q.goto(srv.url); await q.waitForTimeout(600);
  const other = await ctx.newPage(); await other.goto(srv.url); await other.waitForTimeout(400);
  await other.evaluate(() => { const ev = JSON.parse(localStorage.getItem('bt-events') || '[]'); ev.push({ id: 'partner1', type: 'diaper', kind: 'poo', start: Date.now(), end: Date.now(), by: 'Mayvelis' }); localStorage.setItem('bt-events', JSON.stringify(ev)); });
  await q.bringToFront(); await q.waitForTimeout(500);
  ok('partner notice appears with who and what', /Mayvelis/.test(await text(q, '#toast')) && /Pañal|Diaper/i.test(await text(q, '#toast')), await text(q, '#toast'));
  await q.waitForTimeout(500);
  await q.tap('.tile[data-type=diaper]'); await q.tap('[data-k=pee]'); await q.waitForTimeout(400);
  ok('my own entries do not trigger the partner notice', !/Mayvelis|anotó:|logged:/.test(await text(q, '#toast')), await text(q, '#toast'));
  ok('no errors on partner notice', real(pr).length === 0, real(pr).join(' | '));
  await ctx.close();
}

// 12) hold the diaper card = wet diaper at once (no sheet), undoable; a normal tap still opens the sheet
{
  const { page: q, ctx, problems: pr } = await phone(b, { shots });
  await q.goto(srv.url); await q.waitForTimeout(600);
  const hold = async (ms) => { const bx = await q.locator('.tile[data-type=diaper]').boundingBox(); const x = bx.x + 80, y = bx.y + 40; await q.dispatchEvent('.tile[data-type=diaper]', 'pointerdown', { clientX: x, clientY: y, pointerId: 1, pointerType: 'touch', isPrimary: true }); await q.waitForTimeout(ms); await q.dispatchEvent('.tile[data-type=diaper]', 'pointerup', { clientX: x, clientY: y, pointerId: 1, pointerType: 'touch', isPrimary: true }); await q.dispatchEvent('.tile[data-type=diaper]', 'click'); await q.waitForTimeout(300); };
  await hold(150);
  ok('a short press opens the sheet as before', await q.isVisible('#sheet') && (await text(q, '#diaper-count')) === '');
  await q.tap('#sheet-backdrop', { position: { x: 20, y: 20 } }); await q.waitForTimeout(300);
  await hold(750);
  ok('holding logs a wet diaper at once, sheet stays closed', await q.isHidden('#sheet') && (await text(q, '#diaper-count')) === '1' && /Pipí|Pee/i.test(await text(q, '#diaper-sub')), await text(q, '#diaper-count'));
  ok('and it offers Undo', await q.isVisible('#undo'));
  await q.tap('#undo'); await q.waitForTimeout(300);
  ok('undo removes it', (await text(q, '#diaper-count')) === '');
  ok('no errors on hold', real(pr).length === 0, real(pr).join(' | '));
  await ctx.close();
}

// 13) quick actions from the icon menu (installed web app shortcuts; Android launcher shortcuts use the same entry point)
{
  const mf = JSON.parse(await (await fetch(srv.url + 'manifest.webmanifest')).text());
  ok('the app declares four icon-menu shortcuts', (mf.shortcuts || []).length === 4);
  const open = async (q) => { const { page: z, ctx, problems: pr } = await phone(b, { shots }); await z.goto(srv.url + '?quick=' + q); await z.waitForTimeout(1400); return { z, ctx, pr }; };
  let r = await open('diaper-pee');
  ok('shortcut "wet diaper" logs it straight away, with Undo', (await text(r.z, '#diaper-count')) === '1' && await r.z.isVisible('#undo') && await r.z.isHidden('#sheet'));
  ok('and cleans the address bar', !(await r.z.evaluate(() => location.search)).includes('quick'));
  await r.z.reload(); await r.z.waitForTimeout(900);
  ok('reloading does not log it twice', (await text(r.z, '#diaper-count')) === '1'); await r.ctx.close();
  r = await open('sleep'); ok('shortcut "sleep" opens the sleep sheet', await r.z.isVisible('#sheet [data-m="0"]')); await r.ctx.close();
  r = await open('nursing'); ok('shortcut "breast" opens the side picker', await r.z.isVisible('#sheet [data-side="L"]')); await r.ctx.close();
  r = await open('bottle'); ok('shortcut "bottle" opens the amounts', await r.z.isVisible('#sheet [data-ml="90"]')); await r.ctx.close();
  r = await open('nonsense'); ok('an unknown shortcut does nothing and breaks nothing', await r.z.isHidden('#sheet') && real(r.pr).length === 0, real(r.pr).join(' | ')); await r.ctx.close();
}

// ---------- SWIPE between tabs ----------
{
  const { page: z, ctx } = await phone(b, { shots }); await z.goto(srv.url); await z.waitForTimeout(700);
  const swipe = (dx, dy = 0, sel = '#view-home') => z.evaluate(([dx, dy, sel]) => {
    const el = document.querySelector(sel) || document.body; const mk = (type, x, y) => { const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: y }); return new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] }); };
    el.dispatchEvent(mk('touchstart', 200, 300)); el.dispatchEvent(mk('touchend', 200 + dx, 300 + dy));
  }, [dx, dy, sel]);
  const cur = () => z.evaluate(() => document.querySelector('nav button.active').dataset.view);
  await swipe(-120); ok('swipe left on Home goes to History', (await cur()) === 'history');
  await swipe(-120, 0, '#view-history'); ok('swipe left again goes to Summary', (await cur()) === 'summary');
  await swipe(120, 0, '#view-summary'); ok('swipe right goes back to History', (await cur()) === 'history');
  await swipe(-30, 0, '#view-history'); ok('a short swipe does nothing', (await cur()) === 'history');
  await swipe(-100, 120, '#view-history'); ok('a mostly vertical drag does nothing', (await cur()) === 'history');
  await z.tap('nav [data-view=home]'); await swipe(120); ok('swipe right on the first tab stays put', (await cur()) === 'home');
  await z.tap('.tile[data-type=sleep]'); await swipe(-120, 0, '#sheet'); ok('swipe inside an open sheet does not change tab', (await cur()) === 'home');
  await ctx.close();
}

ok('no errors during the whole journey', real(problems).length === 0, real(problems).join(' | '));
await b.close(); srv.close(); process.exit(done() ? 1 : 0);
