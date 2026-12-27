// Quick ml chips follow what she drinks (local test mode). Usage: node tests/e2e-mlchips.mjs
import { chromium } from 'playwright';
import { cpSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { tmpdir } from 'node:os';
const dir = join(tmpdir(), 'cobijito-e2e-mlchips'); rmSync(dir, { recursive: true, force: true });
cpSync(new URL('../public', import.meta.url).pathname, dir, { recursive: true });
writeFileSync(join(dir, 'firebase-config.js'), 'export const firebaseConfig = {};\n');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/json', '.png': 'image/png' };
const srv = createServer((req, res) => { try { const f = join(dir, req.url.split('?')[0] === '/' ? 'index.html' : req.url.split('?')[0]); const b = readFileSync(f); res.writeHead(200, { 'content-type': types[extname(f)] || 'text/plain' }); res.end(b); } catch { res.writeHead(404); res.end(); } }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
let fails = 0; const ok = (n, c) => { console.log(c ? 'ok  ' : 'FAIL', n); if (!c) fails++; };
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-CL' })).newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(url); await p.waitForTimeout(800);
const chips = async () => { await p.click('.tile[data-type=food]'); await p.waitForTimeout(200); await p.click('#ftabs [data-tab=bottle]'); await p.waitForTimeout(200); return p.$$eval('[data-ml]', (a) => a.map((x) => +x.dataset.ml)); };
ok('starter chips with no history', JSON.stringify(await chips()) === '[30,60,90,120,150,180]');
for (const ml of [170, 180, 190, 180]) { await p.fill('#mlc', String(ml)); await p.click('#mls'); await p.waitForTimeout(500); await chips(); }
const c = await p.$$eval('[data-ml]', (a) => a.map((x) => +x.dataset.ml));
console.log(c);
ok('chips centred near 180', c.length === 6 && c.includes(180) && c[0] >= 120 && c[5] <= 240);
ok('no page errors', errs.length === 0);
await b.close(); srv.close(); process.exit(fails ? 1 : 0);
