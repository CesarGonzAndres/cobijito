// Sleep naming: naps are numbered per day ("Siesta 1, 2..."), the night is "Noche", awake windows are "Vigilia n", and Home says when she woke up.
// Usage: node tests/e2e-sleep.mjs [--shots dir]   (set CHROMIUM_PATH if Playwright's own browser is not installed)
import { serveLocal, launch, phone, reporter } from './lib/harness.mjs';
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const srv = serveLocal('sleep'); const b = await launch(); const { ok, done } = reporter();
const { page: p, problems, shot } = await phone(b, { shots });
const H = 3600000;
// fixed clock: 22 Dec 2026 14:00 in Santiago (UTC-3) = 17:00Z. Night sleep 21:30 -> 09:00 (ended 5 h ago), naps 10:30-12:00 and 12:30... no: 11:00-12:00 and 13:00-13:30
const now = Date.UTC(2026, 11, 22, 17, 0), at = (h, m = 0) => Date.UTC(2026, 11, 22, h + 3, m); // h = Santiago clock hour
const ev = [
  { id: 'n0', type: 'sleep', start: at(-2, 30), end: at(9) },
  { id: 'a', type: 'sleep', start: at(11), end: at(12) },
  { id: 'b', type: 'sleep', start: at(13), end: at(13, 30) },
];
await p.clock.setFixedTime(now);
await p.addInitScript((e) => { if (!localStorage.getItem('bt-events')) { localStorage.setItem('bt-events', JSON.stringify(e)); localStorage.setItem('bt-settings', JSON.stringify({ birthDate: '2026-09-10' })); } }, ev);
await p.goto(srv.url); await p.waitForTimeout(700);
ok('Home says when she woke up', /Despertó\s*9:00|Despertó\s*09:00|9:00\s*Despertó|09:00\s*Despertó/.test(await p.textContent('#sleeptoday')), await p.textContent('#sleeptoday'));
const plan = await p.textContent('#dayplan-list');
ok('Home shows the day plan: wake, naps done, naps to come, bed', /Siesta 1/.test(plan) && /Siesta 3/.test(plan) && /A dormir/.test(plan), plan);
await shot('home'); if (shots) await (await p.$('#dayplan')).screenshot({ path: shots + '/dayplan.png' });
await p.tap('nav [data-view=history]'); await p.waitForTimeout(300);
const txt = await p.textContent('#history-list');
ok('history names the naps', /Siesta 1/.test(txt) && /Siesta 2/.test(txt), txt.slice(0, 200));
ok('history names the awake windows', /Vigilia \d/.test(txt), txt.slice(0, 200));
await shot('history');
ok('no errors', problems.filter((x) => !/sentry|ERR_TUNNEL|ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(x)).length === 0, problems.join(' | '));
await b.close(); srv.close(); process.exit(done() ? 1 : 0);
