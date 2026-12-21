// Usability + regression test for several children (local test mode, never touches Firebase).
// Walks add / switch (header and Settings) / edit / log per child / history + summary isolation / CSV / delete / languages,
// on a phone and a desktop viewport. Usage: node tests/e2e-babies.mjs [screenshot-dir]
import { chromium } from 'playwright';
import { cpSync, rmSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { tmpdir } from 'node:os';
const shots = process.argv[2]; if (shots) mkdirSync(shots, { recursive: true });
const dir = join(tmpdir(), 'cobijito-e2e-babies'); rmSync(dir, { recursive: true, force: true });
cpSync(new URL('../public', import.meta.url).pathname, dir, { recursive: true });
writeFileSync(join(dir, 'firebase-config.js'), 'export const firebaseConfig = {};\n');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/json', '.png': 'image/png' };
const srv = createServer((req, res) => { try { const f = join(dir, req.url.split('?')[0] === '/' ? 'index.html' : req.url.split('?')[0]); const b = readFileSync(f); res.writeHead(200, { 'content-type': types[extname(f)] || 'text/plain' }); res.end(b); } catch { res.writeHead(404); res.end(); } }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
let fails = 0; const ok = (name, cond) => { console.log(cond ? 'ok  ' : 'FAIL', name); if (!cond) fails++; };
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const lum = (c) => { const [r, g, bl] = c.match(/\d+(\.\d+)?/g).slice(0, 3).map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * bl; };
const contrast = (a, c) => { const [x, y] = [lum(a), lum(c)].sort((m, n) => n - m); return (x + .05) / (y + .05); };

for (const [label, vp, scale] of [['movil', { width: 390, height: 844 }, 2], ['escritorio', { width: 1280, height: 800 }, 1]]) {
  console.log(`\n== ${label} ==`);
  const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: scale, locale: 'es-CL' }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
  const snap = (n) => shots && p.screenshot({ path: join(shots, `${label}-${n}.png`) });
  const go = async (v) => { await p.click(`nav [data-view=${v}]`); await p.waitForTimeout(250); };
  const log = async (tile, pick) => { await p.click(`.tile[data-type=${tile}]`); await p.waitForTimeout(200); await pick(); await p.waitForTimeout(350); };
  const sleepNow = () => log('sleep', () => p.click('[data-m="0"]'));
  const diaper = () => log('diaper', () => p.click('[data-k=pee]'));
  const formula = (ml) => log('food', async () => { await p.click('[data-tab=bottle]'); await p.waitForTimeout(150); await p.click(`[data-ml="${ml}"]`); });
  const rows = () => p.locator('#history-list .row').count();
  const noOverflow = async () => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

  await p.goto(url); await p.waitForTimeout(700);
  // ---- one child ----
  await go('settings'); await p.fill('#set-name', 'Valentina'); await p.fill('#set-birth', '2026-03-10'); await p.press('#set-birth', 'Tab');
  ok('one child: one card, active', (await p.locator('.baby-card').count()) === 1 && (await p.locator('.baby-card.on').count()) === 1);
  ok('one child: switcher hidden', await p.isHidden('#baby-select'));
  await p.click('#btn-delete-baby'); await p.waitForTimeout(300);
  ok('only child: delete explains instead of deleting', await p.isVisible('#do-add') && (await p.locator('#dd-go').count()) === 0);
  await p.click('#do-close'); await p.waitForTimeout(200);
  await go('home'); await sleepNow(); await diaper();
  // ---- add second child, validation ----
  await go('settings'); await p.click('#btn-new-baby'); await p.waitForTimeout(300);
  await p.click('#nb-save'); ok('add: empty name is refused', (await p.textContent('#nb-err')).length > 0 && await p.isVisible('#nb-name'));
  await p.fill('#nb-name', 'Mateo'); await p.selectOption('#nb-sex', 'boy'); await p.fill('#nb-birth', '2026-11-02'); await snap('1-agregar'); await p.click('#nb-save'); await p.waitForTimeout(700);
  ok('add: second child becomes active and the switcher appears', await p.isVisible('#baby-select') && (await p.inputValue('#baby-select')) !== 'b1');
  ok('add: header selector shows the new child (not stale)', (await p.locator('#baby-select option:checked').textContent()) === 'Mateo');
  await go('settings');
  ok('settings: two cards, active one is Mateo', (await p.locator('.baby-card').count()) === 2 && /Mateo/.test(await p.textContent('.baby-card.on')));
  ok('settings: per-child heading names Mateo', /MATEO/i.test(await p.textContent('#sec-baby')));
  ok('settings: no horizontal scroll', await noOverflow()); await snap('2-ajustes');
  // ---- isolation: log only for Mateo ----
  await go('home'); await formula(90); await sleepNow();
  await go('history'); const mateoRows = await rows(); ok('Mateo history has his 2 entries', mateoRows === 2);
  await go('summary'); await p.click('#period [data-p=day]'); await p.waitForTimeout(300); const sumMateo = await p.textContent('#summary-body');
  // ---- switch from the header ----
  await go('home'); await p.selectOption('#baby-select', 'b1'); await p.waitForTimeout(400);
  ok('header switch: heading data is Valentina', /Valentina/.test(await p.locator('#baby-select option:checked').textContent()));
  await go('history'); ok('Valentina history has only her 2 entries (no Mateo data)', (await rows()) === 2 && !/90/.test(await p.textContent('#history-list')));
  await go('summary'); await p.waitForTimeout(200); ok('summary differs between children', (await p.textContent('#summary-body')) !== sumMateo);
  await go('settings'); ok('header switch is mirrored in Settings', /Valentina/.test(await p.textContent('.baby-card.on')));
  // ---- switch from Settings, edit ----
  await p.click('.baby-card:not(.on)'); await p.waitForTimeout(400);
  ok('settings switch: header follows', (await p.locator('#baby-select option:checked').textContent()) === 'Mateo');
  await p.fill('#set-name', 'Mateo Andrés'); await p.press('#set-name', 'Tab'); await p.waitForTimeout(300);
  ok('edit: name shows on card, header, heading', /Mateo Andrés/.test(await p.textContent('.baby-card.on')) && (await p.locator('#baby-select option:checked').textContent()) === 'Mateo Andrés' && /ANDRÉS/i.test(await p.textContent('#sec-baby')));
  await p.fill('#set-nfrom', '20:00'); await p.press('#set-nfrom', 'Tab'); await p.waitForTimeout(200);
  await p.click('.baby-card:not(.on)'); await p.waitForTimeout(300);
  ok('night window is per child', (await p.inputValue('#set-nfrom')) === '19:00');
  await p.click('.baby-card:not(.on)'); await p.waitForTimeout(300);
  ok('...and kept for Mateo', (await p.inputValue('#set-nfrom')) === '20:00');
  // ---- long name / touch targets / dropdown readability ----
  await p.fill('#set-name', 'María de los Ángeles Fernanda Josefina'.slice(0, 30)); await p.press('#set-name', 'Tab'); await p.waitForTimeout(300);
  const clipped = await p.evaluate(() => { const c = document.querySelector('.baby-card.on'); return c.scrollWidth > c.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth + 1; });
  ok('long name does not break the card or the page', !clipped); await snap('3-nombre-largo');
  await p.fill('#set-name', 'Mateo'); await p.press('#set-name', 'Tab');
  const small = await p.evaluate(() => [...document.querySelectorAll('#view-settings button, #view-settings select, #view-settings input:not([type=checkbox])')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 40).map((e) => e.id || e.className));
  ok('settings touch targets are at least 40px tall', small.length === 0); if (small.length) console.log('   small:', small);
  await go('home');
  const dd = await p.evaluate(() => { const s = document.querySelector('#baby-select'), o = s.options[0], a = getComputedStyle(s), c = getComputedStyle(o); return { sb: a.backgroundColor, sc: a.color, ob: c.backgroundColor, oc: c.color, scheme: a.colorScheme }; });
  ok('selector text is readable on its background (closed)', contrast(dd.sb.startsWith('rgba(0, 0, 0, 0)') ? 'rgb(14,16,19)' : dd.sb, dd.sc) >= 4.5);
  ok('dropdown menu options are readable (open menu is drawn from the option colours)', contrast(dd.ob, dd.oc) >= 4.5 && dd.scheme === 'dark');
  // the closed select (and so the phone's menu, which copies its width) must show the full name, or as much as the header allows
  const room = vp.width - 170;
  await go('settings'); await p.fill('#set-name', 'Mateo Andrés Fernández de la Cruz'.slice(0, 30)); await p.press('#set-name', 'Tab'); await go('home'); await p.waitForTimeout(200);
  const w = await p.evaluate(() => { const s = document.querySelector('#baby-select'); const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(s).font; return { box: s.getBoundingClientRect().width, need: c.measureText(s.options[s.selectedIndex].text).width + 36 }; });
  ok('selector is wide enough for the full name (or the room available)', w.box + 1 >= Math.min(w.need, room));
  await snap('4b-nombre-largo-cabecera');
  await go('settings'); await p.fill('#set-name', 'Mateo'); await p.press('#set-name', 'Tab'); await go('home');
  await snap('4-cabecera');
  // ---- CSV ----
  await go('settings'); const dl = p.waitForEvent('download'); await p.click('#btn-export'); const d = await dl;
  const csv = readFileSync(await d.path(), 'utf8'); ok('CSV has only the active child (Mateo)', csv.includes('Mateo') && !csv.includes('Valentina') && csv.split('\n').length === 3);
  // ---- delete: cancel, wrong word, right word ----
  await p.click('#btn-delete-baby'); await p.waitForTimeout(500);
  ok('delete sheet shows the entry count and export', /2/.test(await p.textContent('#sheet')) && await p.isVisible('#dd-export'));
  await p.fill('#dd-word', 'Matea'); ok('delete: wrong name keeps it locked', await p.isDisabled('#dd-go'));
  await snap('5-eliminar'); await p.click('#dd-cancel'); await p.waitForTimeout(300);
  ok('cancel closes and removes nothing', (await p.locator('.baby-card').count()) === 2 && await p.isHidden('#sheet'));
  await p.click('#btn-delete-baby'); await p.waitForTimeout(300); await p.fill('#dd-word', ' mateo '); ok('delete: name is trimmed and case-insensitive', !(await p.isDisabled('#dd-go')));
  await p.click('#dd-go'); await p.waitForTimeout(800);
  ok('delete: one card left, Valentina active, switcher gone', (await p.locator('.baby-card').count()) === 1 && /Valentina/.test(await p.textContent('.baby-card.on')) && await p.isHidden('#baby-select'));
  await go('history'); ok('Valentina data intact after deleting Mateo', (await rows()) === 2);
  await go('settings'); await p.click('#btn-delete-baby'); await p.waitForTimeout(300); ok('last child cannot be deleted', await p.isVisible('#do-add')); await snap('6-unico'); await p.click('#do-add'); await p.waitForTimeout(500);
  ok('"add baby" from that explanation opens the add sheet', await p.isVisible('#nb-name')); await p.click('#nb-cancel'); await p.waitForTimeout(300);
  // ---- languages ----
  for (const lang of ['en', 'pt-BR', 'es']) {
    await p.selectOption('#set-lang', lang); await p.waitForTimeout(250);
    await p.click('#btn-new-baby'); await p.waitForTimeout(250);
    const t1 = await p.textContent('#sheet'); await p.click('#nb-cancel'); await p.waitForTimeout(250);
    await p.click('#btn-delete-baby'); await p.waitForTimeout(250); const t2 = await p.textContent('#sheet'); await p.keyboard.press('Escape'); await p.click('#sheet-backdrop', { position: { x: 5, y: 5 } }).catch(() => {}); await p.waitForTimeout(250);
    const page = await p.textContent('#view-settings');
    ok(`${lang}: new texts are translated (no raw keys)`, !/delBaby|addBaby|babyAdd|secBabies|secFamily|babySettings|exportBaby|babyActive|delOnly/.test(t1 + t2 + page));
  }
  await go('home'); ok(`no page errors (${label})`, errs.length === 0); if (errs.length) console.log(errs);
  await ctx.close();
}
await b.close(); srv.close(); process.exit(fails ? 1 : 0);
