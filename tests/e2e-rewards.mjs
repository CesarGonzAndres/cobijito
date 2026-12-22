// Browser test of the Puntadas tab in local mode: flag, coins, streak, shop.
// Usage: node tests/e2e-rewards.mjs   (needs `playwright` installed; serves public/ with a local-mode copy of the config)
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

const shots = process.env.SHOTS || '';
const DAY = 864e5, now = Date.now(), d0 = new Date(); d0.setHours(0, 0, 0, 0);
const evs = []; // 9 past days of normal logging, skipping 2 days (rest days), plus a few entries today
for (let i = 1; i <= 9; i++) { if (i === 3 || i === 4) continue; const base = d0.getTime() - i * DAY;
  evs.push({ id: 's' + i, type: 'sleep', start: base + 1 * 36e5, end: base + 3 * 36e5, by: 'Papá' }, { id: 'b' + i, type: 'bottle', start: base + 8 * 36e5, ml: 120, by: 'Mamá' }, { id: 'd' + i, type: 'diaper', start: base + 10 * 36e5, kind: 'pee', by: 'Papá' }); }
evs.push({ id: 't1', type: 'diaper', start: Math.max(d0.getTime() + 60000, now - 36e5), kind: 'pee', by: 'Papá' });
await p.addInitScript((e) => { if (!localStorage.getItem('seeded')) { localStorage.setItem('bt-events', JSON.stringify(e)); localStorage.setItem('seeded', '1'); localStorage.setItem('lang', 'es'); } }, evs);
await p.goto(url); await p.waitForTimeout(700);
ok('Puntadas tab hidden for families (flag off)', await p.isHidden('#nav-rewards'));
await p.goto(url + '?rewards=1'); await p.waitForTimeout(900);
ok('tab shows with the preview switch', await p.isVisible('#nav-rewards'));
await p.click('#nav-rewards'); await p.waitForTimeout(400);
const txt = await p.textContent('#rewards-body');
const bal = Number((txt.match(/🧶 (\d+)/) || [])[1]);
ok('coins banked from finished days (7 days x 15 = 105, no weekly bonus yet counted wrongly)', bal >= 105 && bal <= 105 + 40);
ok('streak counts with rest days forgiven', /rw-streak/.test(await p.innerHTML('#rewards-body')) && Number(await p.textContent('.rw-streak b')) >= 5);
ok('papá vs. mamá duel shows both names', /Papá/.test(await p.textContent('#rewards-body')) && /Mamá/.test(await p.textContent('#rewards-body')) && (await p.locator('.rw-duel').count()) === 2);
ok('shop: first guide locked by price, others "soon"', (await p.locator('[data-buy]').count()) === 1);
if (shots) await p.addStyleTag({ content: 'nav{display:none!important;position:static!important}' });
if (shots) await p.screenshot({ path: shots + '/rewards-1.png', fullPage: true });
// buy needs 300: give the family enough through the local ledger, then redeem
await p.evaluate(() => { const v = JSON.parse(localStorage.getItem('bt-rewards')); v.bonus.test = 400; localStorage.setItem('bt-rewards', JSON.stringify(v)); });
await p.goto(url + '?rewards=1'); await p.click('#nav-rewards'); await p.waitForTimeout(500);
ok('redeem enabled with enough coins', await p.isEnabled('[data-buy]'));
await p.click('[data-buy]'); await p.waitForTimeout(400);
ok('guide opens after redeeming', (await p.getAttribute('.rw-item a', 'href')).endsWith('.pdf'));
ok('pdf is served', (await (await fetch(url + (await p.getAttribute('.rw-item a', 'href')))).status) === 200);
if (shots) { await p.screenshot({ path: shots + '/rewards-2.png', fullPage: true }); await p.setViewportSize({ width: 1200, height: 900 }); await p.screenshot({ path: shots + '/rewards-desktop.png' }); }
await p.setViewportSize({ width: 390, height: 900 });
for (const l of ['en', 'pt-BR']) { await p.evaluate((x) => localStorage.setItem('lang', x), l); await p.goto(url + '?rewards=1'); await p.click('#nav-rewards'); await p.waitForTimeout(300); ok('renders in ' + l, !/undefined|rw[A-Z]/.test(await p.textContent('#rewards-body'))); }
ok('no page errors', errs.length === 0);
await b.close(); srv.close(); process.exit(fails ? 1 : 0);
