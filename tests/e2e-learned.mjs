// Resumen "Lo que aprendimos de ...": sentences from the baby's own log, hidden while there is too little data.
// Usage: node tests/e2e-learned.mjs [--shots dir]
import { serveLocal, launch, phone, reporter } from './lib/harness.mjs';
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const srv = serveLocal('learned'); const b = await launch(); const { ok, done } = reporter();
const now = Date.UTC(2026, 11, 22, 17, 0); // 22 Dec 2026 14:00 Santiago
const at = (day, h, m = 0) => Date.UTC(2026, 11, day, h + 3, m);
const many = [];
for (let d = 10; d <= 21; d++) {
  many.push({ id: 'n' + d, type: 'sleep', start: at(d - 1, 20, 30), end: at(d, 6, 30) });
  many.push({ id: 'a' + d, type: 'sleep', start: at(d, 7, 50), end: at(d, 9, 20) });
  many.push({ id: 'b' + d, type: 'sleep', start: at(d, 14), end: at(d, 14, 40) });
}
const few = [{ id: 'x1', type: 'sleep', start: at(21, 10), end: at(21, 11) }];
for (const [name, ev] of [['many', many], ['few', few]]) {
  const { page: p, problems, shot } = await phone(b, { shots });
  await p.clock.setFixedTime(now);
  await p.addInitScript((e) => { if (!localStorage.getItem('bt-events')) { localStorage.setItem('bt-events', JSON.stringify(e)); localStorage.setItem('bt-settings', JSON.stringify({ babyName: 'Marcela' })); } }, ev);
  await p.goto(srv.url); await p.waitForTimeout(600);
  await p.tap('nav [data-view=summary]'); await p.waitForTimeout(400);
  await p.tap('#period [data-p=week]'); await p.waitForTimeout(300);
  const txt = await p.textContent('#summary-body');
  if (name === 'many') {
    ok('many: titled with the name', /Lo que aprendimos de Marcela/.test(txt), txt.slice(0, 200));
    ok('many: morning wake and nap lengths', /despierta 1h 20m/.test(txt) && /primera siesta suele durar 1h 30m y la última 40m/.test(txt));
    ok('many: shows the days basis', /según \d+ días/.test(txt));
    await p.locator('h3:has-text("Lo que aprendimos")').scrollIntoViewIfNeeded(); await shot('learned-many');
  } else ok('few: card hidden', !/Lo que aprendimos/.test(txt));
  ok(name + ': no errors', problems.filter((x) => !/sentry|ERR_TUNNEL|ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(x)).length === 0, problems.join(' | '));
}
await b.close(); srv.close(); process.exit(done() ? 1 : 0);
