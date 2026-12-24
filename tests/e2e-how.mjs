// "Cómo duerme": optional how-chips in the sleep sheet (cuna/brazos/coche/paseo), saved with the tap on a time, shown in history.
// Usage: node tests/e2e-how.mjs [--shots dir]
import { serveLocal, launch, phone, reporter } from './lib/harness.mjs';
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const srv = serveLocal('how'); const b = await launch(); const { ok, done } = reporter();
const { page: p, problems, shot } = await phone(b, { shots });
const now = Date.UTC(2026, 11, 22, 17, 0), at = (h, m = 0) => Date.UTC(2026, 11, 22, h + 3, m);
await p.clock.setFixedTime(now);
await p.addInitScript((e) => { if (!localStorage.getItem('bt-events')) localStorage.setItem('bt-events', JSON.stringify(e)); }, [{ id: 'n0', type: 'sleep', start: at(-2, 30), end: at(9) }]);
await p.goto(srv.url); await p.waitForTimeout(700);
const events = () => p.evaluate(() => JSON.parse(localStorage.getItem('bt-events')));
// start a nap marking "Paseo", then stop it marking nothing new (keeps the chosen way)
await p.tap('[data-type=sleep]'); await p.waitForTimeout(300);
ok('four chips shown', (await p.locator('#how [data-how]').count()) === 4);
await p.tap('#how [data-how=walk]');
await shot('chips');
await p.tap('.offsets [data-m="0"]'); await p.waitForTimeout(500);
let run = (await events()).find((e) => e.end == null);
ok('nap saved with how=walk', run?.how === 'walk', JSON.stringify(run));
await p.clock.setFixedTime(now + 20 * 60000);
await p.tap('[data-type=sleep]'); await p.waitForTimeout(300);
ok('chip pre-selected when stopping', (await p.getAttribute('#how [data-how=walk]', 'aria-pressed')) === 'true');
await p.tap('#how [data-how=walk]'); // tap again: clear
await p.tap('#how [data-how=crib]');
await p.tap('.offsets [data-m="0"]'); await p.waitForTimeout(500);
run = (await events()).find((e) => e.id === run.id);
ok('stopped nap now how=crib', run.end != null && run.how === 'crib', JSON.stringify(run));
await p.tap('nav [data-view=history]'); await p.waitForTimeout(300);
ok('history shows Cuna', /Cuna/.test(await p.textContent('#history-list')));
await p.clock.setFixedTime(now + 40 * 60000);
// sleep without choosing anything stays plain (one tap)
await p.tap('nav [data-view=home]'); await p.waitForTimeout(300);
await p.tap('[data-type=sleep]'); await p.waitForTimeout(300); await p.tap('.offsets [data-m="0"]'); await p.waitForTimeout(400);
ok('no how when not chosen', !('how' in (await events()).find((e) => e.end == null && e.id !== run.id)));
ok('no errors', problems.filter((x) => !/sentry|ERR_TUNNEL|ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(x)).length === 0, problems.join(' | '));
await b.close(); srv.close(); process.exit(done() ? 1 : 0);
