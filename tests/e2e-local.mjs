// Browser test of the app in local test mode (no Firebase): children, screen time, languages, history paging, export.
// Usage: node tests/e2e-local.mjs   (needs `playwright` installed; serves public/ with a local-mode copy of the config)
import { chromium } from 'playwright';
import { cpSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { tmpdir } from 'node:os';
const dir = join(tmpdir(), 'cobijito-e2e'); rmSync(dir, { recursive: true, force: true });
cpSync(new URL('../public', import.meta.url).pathname, dir, { recursive: true });
writeFileSync(join(dir, 'firebase-config.js'), 'export const firebaseConfig = {};\n'); // empty = local mode
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/json', '.png': 'image/png' };
const srv = createServer((req, res) => { try { const f = join(dir, req.url.split('?')[0] === '/' ? 'index.html' : req.url.split('?')[0]); const b = readFileSync(f); res.writeHead(200, { 'content-type': types[extname(f)] || 'text/plain' }); res.end(b); } catch { res.writeHead(404); res.end(); } }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
let fails = 0; const ok = (name, cond) => { console.log(cond ? 'ok  ' : 'FAIL', name); if (!cond) fails++; };
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] }); const p = await b.newPage({ viewport: { width: 390, height: 900 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
await p.goto(url); await p.waitForTimeout(700);
ok('app opens in local mode', await p.isVisible('#app'));
ok('child switcher hidden with one child', await p.isHidden('#baby-select'));
ok('screen-time tile off by default', await p.isHidden('#tile-screen'));
await p.click('nav [data-view=settings]'); await p.check('#set-screen'); await p.click('nav [data-view=home]'); await p.waitForTimeout(300);
await p.click('#tile-screen'); await p.click('[data-m="45"]'); await p.waitForTimeout(400);
ok('screen time logged', (await p.textContent('#screen-sub')).includes('45'));
await p.click('nav [data-view=settings]'); await p.click('#btn-new-baby'); await p.fill('#nb-name', 'Mateo'); await p.selectOption('#nb-sex', 'boy'); await p.fill('#nb-birth', '2026-06-01'); await p.click('#nb-save'); await p.waitForTimeout(500);
ok('switcher shows with two children', await p.isVisible('#baby-select'));
ok('second child starts empty (screen setting is per child)', await p.isHidden('#tile-screen'));
await p.click('nav [data-view=settings]'); await p.waitForTimeout(200);
ok('settings lists two children, new one active with age', (await p.locator('.baby-card').count()) === 2 && /Activo|Active/.test(await p.textContent('.baby-card.on')) && !/Sin fecha|No birth/.test(await p.textContent('.baby-card.on')));
await p.click('.baby-card:not(.on)'); await p.waitForTimeout(300);
ok('tapping a card switches the active child', await p.isVisible('#baby-select') && (await p.inputValue('#baby-select')) === 'b1');
await p.click('nav [data-view=home]'); await p.waitForTimeout(200);
ok('first child keeps its data', (await p.textContent('#screen-sub')).includes('45'));
await p.click('nav [data-view=history]'); await p.waitForTimeout(300);
ok('history lists the entry and a load-more button', (await p.locator('#history-list .row').count()) >= 1 && await p.isVisible('#btn-more'));
await p.click('nav [data-view=settings]');
await p.selectOption('#set-lang', 'pt-BR'); await p.waitForTimeout(300);
ok('Portuguese applies', (await p.textContent('#view-settings h2')) === 'Ajustes');
const dl = p.waitForEvent('download'); await p.click('#btn-export'); const d = await dl;
ok('CSV export downloads', d.suggestedFilename() === 'cobijito.csv');
// delete: needs the typed name, then removes the child and falls back to the other one
await p.selectOption('#set-lang', 'es'); await p.click('.baby-card:not(.on)'); await p.waitForTimeout(300);
await p.click('#btn-delete-baby'); await p.waitForTimeout(300);
ok('delete is locked until the name is typed', await p.isDisabled('#dd-go'));
await p.fill('#dd-word', 'mateo'); ok('typing the name unlocks it', !(await p.isDisabled('#dd-go')));
await p.click('#dd-go'); await p.waitForTimeout(600);
ok('child removed, one card left', (await p.locator('.baby-card').count()) === 1);
await p.click('#btn-delete-baby'); await p.waitForTimeout(300);
ok('last child cannot be deleted', await p.isVisible('#do-add') && (await p.locator('#dd-go').count()) === 0);
await p.click('#do-close'); await p.waitForTimeout(200);
await p.click('nav [data-view=summary]'); await p.click('#period [data-p=week]'); await p.waitForTimeout(300);
ok('week summary shows "still learning" pattern card with little data', /🌱/.test(await p.textContent('#summary-body')));
await p.click('#period [data-p=month]'); await p.waitForTimeout(300);
ok('month summary renders with 30 bars and no page errors', (await p.locator('#summary-body .bars.long .bar').count()) >= 30 && !(await p.textContent('#summary-body')).includes('undefined'));
await p.click('#period [data-p=week]'); await p.waitForTimeout(200);
// ----- nap timer + family alerts + reference table (fresh page, Spanish, baby born ~7 months ago) -----
{
  const q = await b.newPage({ viewport: { width: 390, height: 900 } }); const qerrs = []; q.on('pageerror', (e) => qerrs.push(e.message));
  const birth = new Date(Date.now() - 200 * 86400000).toISOString().slice(0, 10);
  await q.addInitScript(() => { localStorage.setItem('lang', 'es'); });
  await q.goto(url); await q.waitForTimeout(600);
  await q.click('nav [data-view=settings]'); await q.fill('#set-birth', birth); await q.dispatchEvent('#set-birth', 'change'); await q.waitForTimeout(300);
  // Keep "night" far from the current time so the test does not depend on when it runs (a nap that starts at night gets no timer).
  const hh = (d) => String(new Date(Date.now() + d * 3600000).getHours()).padStart(2, '0') + ':00';
  await q.fill('#set-nfrom', hh(6)); await q.dispatchEvent('#set-nfrom', 'change'); await q.fill('#set-nto', hh(8)); await q.dispatchEvent('#set-nto', 'change'); await q.waitForTimeout(300);
  const cards = await q.locator('#alerts-list .alert-card').count();
  ok('five alert cards in Settings', cards === 5);
  ok('all four alerts are on by default (all but the nap timer wait for her own pattern)', (await q.locator('#alerts-list .alert-card input[data-f=on]:checked').count()) === 4);
  ok('reference table lists 7 age bands with sources', (await q.locator('#refs-body tbody tr').count()) === 7 && (await q.locator('#refs-body .src a').count()) >= 4);
  ok('her current age band is highlighted', (await q.locator('#refs-body tr.me').count()) === 1);
  await q.click('nav [data-view=home]'); await q.click('[data-type=sleep]'); await q.click('[data-m="0"]'); await q.waitForTimeout(500);
  const line = await q.textContent('#napcard');
  ok('nap running shows the countdown (age typical 1h 30m)', /Despertar sugerido/.test(line) && /faltan/.test(line) && /según su edad/.test(line) && await q.isHidden('#nap'));
  await q.screenshot({ path: process.env.SHOTS ? process.env.SHOTS + '/home-timer.png' : '/tmp/home-timer.png' });
  await q.click('[data-type=sleep]'); await q.waitForTimeout(300);
  ok('sleep sheet shows the countdown too', /faltan/.test(await q.textContent('#st-nap')));
  await q.keyboard.press('Escape'); await q.evaluate(() => document.querySelector('#sheet-backdrop').click()); await q.waitForTimeout(300);
  await q.click('nav [data-view=settings]');
  await q.selectOption('.alert-card[data-key=nap] select[data-f=mode]', 'custom'); await q.waitForTimeout(200);
  await q.fill('.alert-card[data-key=nap] input[data-f=minutes]', '20'); await q.dispatchEvent('.alert-card[data-key=nap] input[data-f=minutes]', 'change'); await q.waitForTimeout(300);
  await q.click('nav [data-view=home]'); await q.waitForTimeout(300);
  ok('fixed minutes show the fixed source', /fijo/.test(await q.textContent('#napcard')));
  await q.click('nav [data-view=settings]'); await q.uncheck('.alert-card[data-key=nap] input[data-f=on]'); await q.waitForTimeout(300);
  await q.click('nav [data-view=home]'); await q.waitForTimeout(300);
  ok('turning the nap alert off hides the countdown', await q.isHidden('#napcard'));
  await q.click('nav [data-view=settings]'); await q.evaluate(() => { document.querySelector('#view-settings .refs').open = true; }); await q.waitForTimeout(200);
  await q.locator('#alerts-list').scrollIntoViewIfNeeded();
  await q.screenshot({ path: process.env.SHOTS ? process.env.SHOTS + '/settings-alerts.png' : '/tmp/settings-alerts.png', fullPage: true });
  ok('no page errors (alerts)', qerrs.length === 0); if (qerrs.length) console.log(qerrs);
}
{ // gradual bedtime plan
  const r = await b.newPage({ viewport: { width: 390, height: 900 } }); const rerrs = []; r.on('pageerror', (e) => rerrs.push(e.message));
  await r.goto(url); await r.waitForTimeout(600);
  await r.click('nav [data-view=settings]'); await r.waitForTimeout(200);
  ok('bedtime plan form shows with no plan', await r.isVisible('#bp-start-btn'));
  ok('wake-up fields start hidden', await r.isHidden('#bp-wstart')); await r.check('#bp-wake-on'); ok('checking the box shows them', await r.isVisible('#bp-wstart'));
  await r.fill('#bp-start', '22:30'); await r.fill('#bp-target', '20:30'); await r.fill('#bp-wstart', '09:30'); await r.fill('#bp-wtarget', '07:30'); await r.click('#bp-start-btn'); await r.waitForTimeout(400);
  ok('plan shows today wake-up (09:15) and its goal', /9:15|09:15/.test(await r.textContent('#bedplan')) && /7:30|07:30/.test(await r.textContent('#bedplan')));
  ok('plan starts at the first step (22:15) and shows the goal', /22:15|10:15/.test(await r.textContent('#bedplan')) && /20:30|8:30/.test(await r.textContent('#bedplan')));
  await r.locator('#bedplan').scrollIntoViewIfNeeded();
  await r.screenshot({ path: process.env.SHOTS ? process.env.SHOTS + '/bedplan.png' : '/tmp/bedplan.png' });
  await r.click('#bp-stop'); await r.waitForTimeout(300);
  ok('stopping the plan brings the form back', await r.isVisible('#bp-start-btn'));
  ok('no page errors (bed plan)', rerrs.length === 0); if (rerrs.length) console.log(rerrs);
}
ok('no page errors', errs.length === 0); if (errs.length) console.log(errs);
await b.close(); srv.close(); process.exit(fails ? 1 : 0);
