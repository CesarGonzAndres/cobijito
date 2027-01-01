// Shared bits for the user-journey tests: serves public/ in local mode (no Firebase, nothing leaves the machine) and gives a phone-like browser.
import { chromium } from 'playwright';
import { cpSync, rmSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { tmpdir } from 'node:os';

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/json', '.png': 'image/png', '.txt': 'text/plain' };

export function serveLocal(name = 'journeys') {
  const dir = join(tmpdir(), `cobijito-${name}`); rmSync(dir, { recursive: true, force: true });
  cpSync(new URL('../../public', import.meta.url).pathname, dir, { recursive: true });
  writeFileSync(join(dir, 'firebase-config.js'), 'export const firebaseConfig = {};\n'); // empty = local mode: data stays in the browser
  const srv = createServer((req, res) => {
    try { const p = req.url.split('?')[0]; const f = join(dir, p === '/' ? 'index.html' : p); const b = readFileSync(f); res.writeHead(200, { 'content-type': types[extname(f)] || 'text/plain' }); res.end(b); }
    catch { res.writeHead(404); res.end(); }
  }).listen(0);
  return { url: `http://localhost:${srv.address().port}/`, close: () => srv.close() };
}

export const launch = () => chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });

// A phone held in one hand: touch, small viewport, taps instead of clicks.
export async function phone(browser, { w = 390, h = 780, lang = 'es-CL', shots } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: lang, timezoneId: 'America/Santiago' });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  page.on('requestfailed', (r) => problems.push('requestfailed: ' + r.url()));
  page.on('dialog', (d) => d.accept());
  const shot = async (name) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, name + '.png') }); } };
  return { ctx, page, problems, shot };
}

export function reporter() {
  let fails = 0;
  const ok = (name, cond, extra = '') => {
    console.log(cond ? 'ok  ' : 'FAIL', name, cond ? '' : extra);
    if (!cond) { fails++; if (process.env.GITHUB_ACTIONS) console.log(`::error title=${name.replace(/[:,%\n]/g, ' ').slice(0, 120)}::${String(extra).replace(/%/g, '%25').replace(/\n/g, ' ').slice(0, 400)}`); } // shows up on the pull request, not only in the log
  };
  return { ok, done: () => fails };
}
