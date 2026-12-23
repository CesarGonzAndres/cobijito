// Resumen "Día y noche": naps of each day next to the night after it. Also checks the "too little data" message.
// Usage: node tests/e2e-daynight.mjs [--shots dir]
import { serveLocal, launch, phone, reporter } from './lib/harness.mjs';
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const srv = serveLocal('daynight'); const b = await launch(); const { ok, done } = reporter();
const now = Date.UTC(2026, 11, 22, 17, 0); // 22 Dec 2026 14:00 Santiago
const at = (day, h, m = 0) => Date.UTC(2026, 11, day, h + 3, m);
const many = [];
for (let d = 14; d <= 21; d++) { // nap length and night vary by day
  const nap = 1 + (d % 4) * 0.5;
  many.push({ id: 'nap' + d, type: 'sleep', start: at(d, 10), end: at(d, 10) + nap * 3600000 });
  many.push({ id: 'nA' + d, type: 'sleep', start: at(d, 20, 30), end: at(d, 20, 30) + (6 - (d % 4) * 0.5) * 3600000 });
  many.push({ id: 'nB' + d, type: 'sleep', start: at(d + 1, 3, 30), end: at(d + 1, 7) });
}
const few = [{ id: 'x1', type: 'sleep', start: at(21, 10), end: at(21, 11) }, { id: 'x2', type: 'sleep', start: at(21, 21), end: at(22, 6) }];
for (const [name, ev, expect] of [['many', many, /Día y noche[\s\S]*Siestas[\s\S]*Noche larga[\s\S]*Despertares/], ['few', few, /pocos datos/]]) {
  const { page: p, problems, shot } = await phone(b, { shots });
  await p.clock.setFixedTime(now);
  await p.addInitScript((e) => { if (!localStorage.getItem('bt-events')) localStorage.setItem('bt-events', JSON.stringify(e)); }, ev);
  await p.goto(srv.url); await p.waitForTimeout(600);
  await p.tap('nav [data-view=summary]'); await p.waitForTimeout(400);
  await p.tap('#period [data-p=week]'); await p.waitForTimeout(300);
  const txt = await p.textContent('#summary-body');
  ok(name + ': card shows', expect.test(txt), txt.slice(0, 300));
  if (name === 'many') ok('many: both groups compared', /Días con más siesta/.test(txt) && /Días con menos siesta/.test(txt));
  ok(name + ': no cause claimed', !/porque|causa a|por eso/i.test(txt.match(/Día y noche[\s\S]*?(?=<|$)/)?.[0] || ''));
  await p.locator('.dn-row').first().scrollIntoViewIfNeeded().catch(() => {});
  await p.locator('h3:has-text("Día y noche")').scrollIntoViewIfNeeded(); await shot('daynight-' + name);
  ok(name + ': no errors', problems.filter((x) => !/sentry|ERR_TUNNEL|ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(x)).length === 0, problems.join(' | '));
}
await b.close(); srv.close(); process.exit(done() ? 1 : 0);
