// One-tap night wakings: the button exists only while a night sleep runs, logging takes two taps, the count and history follow.
// Usage: node tests/e2e-wakings.mjs [--shots dir]   (set CHROMIUM_PATH if Playwright's own browser is not installed)
import { serveLocal, launch, phone, reporter } from './lib/harness.mjs';
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const srv = serveLocal('wakings'); const b = await launch(); const { ok, done } = reporter();
const real = (a) => a.filter((x) => !/sentry|ERR_TUNNEL|ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(x));
const at = (d, h, m = 0) => Date.UTC(2026, 11, d, h + 3, m); // Santiago clock (UTC-3)

async function run(label, nowMs, events, query, fn) {
  const { page: p, problems, shot } = await phone(b, { shots: shots && `${shots}/${label}` });
  await p.clock.setFixedTime(nowMs);
  await p.addInitScript((e) => { if (!localStorage.getItem('bt-events')) localStorage.setItem('bt-events', JSON.stringify(e)); }, events);
  await p.goto(srv.url + query); await p.waitForTimeout(700);
  await fn(p, shot);
  ok(`${label}: no errors`, real(problems).length === 0, problems.join(' | '));
  await p.context().close();
}

const night = [{ id: 'n', type: 'sleep', start: at(22, 22, 30), end: null }]; // asleep since 22:30
// 03:00, feature on: tap button, tap "chupón", count appears, history lists it
await run('night-on', at(23, 3), night, '?wakings=1', async (p, shot) => {
  ok('button shown during night sleep', await p.isVisible('#waking-btn'));
  await shot('1-home');
  await p.tap('#waking-btn'); await p.waitForTimeout(500);
  await shot('2-awake');
  ok('one tap and Home says she is awake', /Despierta de noche/.test(await p.textContent('#sky-center')), await p.textContent('#sky-center'));
  ok('the button now reads back to sleep', /Volvió a dormir/.test(await p.textContent('#waking-btn')));
  await p.tap('#waking-btn'); await p.waitForTimeout(300);
  await shot('3-back-sheet');
  await p.tap('.calm[data-c=pacifier]'); await p.waitForTimeout(500);
  ok('back asleep: Home says sleeping again', /Durmiendo/.test(await p.textContent('#sky-center')), await p.textContent('#sky-center'));
  ok('button counts the waking', /1 esta noche/.test(await p.textContent('#waking-btn')), await p.textContent('#waking-btn'));
  await p.tap('nav [data-view=history]'); await p.waitForTimeout(300);
  const txt = await p.textContent('#history-list');
  ok('history shows the waking and how she settled', /Despertar nocturno/.test(txt) && /chupón/.test(txt), txt.slice(0, 200));
  await shot('4-history');
  ok('night sleep still one running sleep', /Noche/.test(txt));
  // ending the night by mistake can be undone
  await p.tap('nav [data-view=home]'); await p.waitForTimeout(300);
  ok('the tile says tap when she wakes', /Toca cuando despierte/.test(await p.textContent('#sleep-sub')), await p.textContent('#sleep-sub'));
  ok('the waking button is a different thing', /Despertó un ratito/.test(await p.textContent('#waking-btn')));
  await p.tap('[data-type=sleep]'); await p.waitForTimeout(300);
  await p.tap('.offsets [data-m="0"]'); await p.waitForTimeout(400);
  await shot('5-night-ended');
  ok('toast says she woke up and offers undo', /Despertó/.test(await p.textContent('#toast')) && await p.isVisible('#undo'));
  await p.tap('#undo'); await p.waitForTimeout(400);
  ok('undo puts the night back', /Durmiendo/.test(await p.textContent('#hero-label')) || await p.isVisible('#waking-btn'));
});
// live for everyone since the rules were published (appConfig.nightWakings = true): no preview switch needed
await run('night-default', at(23, 3), night, '', async (p) => { ok('button shown by default during night sleep', await p.isVisible('#waking-btn')); });
// evening wake (22:00, sleep since 20:30 counts as night): the tile says "Toca cuando despierte", tapping Ahora ends it; the short waking can also end the sleep
const evening = [{ id: 'e', type: 'sleep', start: at(22, 20, 30), end: null }];
await run('evening-tile', at(22, 22), evening, '', async (p) => {
  ok('tile says tap when she wakes', /Toca cuando despierte/.test(await p.textContent('#sleep-sub')), await p.textContent('#sleep-sub'));
  await p.tap('[data-type=sleep]'); await p.waitForTimeout(300);
  await p.tap('.offsets [data-m="0"]'); await p.waitForTimeout(500);
  ok('she is shown awake after Ahora', /Despierta/.test(await p.textContent('#hero-label')) || /Toca cuando se duerma/.test(await p.textContent('#sleep-sub')), await p.textContent('#sleep-sub'));
});
await run('evening-stayup', at(22, 22), evening, '', async (p, shot) => {
  await p.tap('#waking-btn'); await p.waitForTimeout(500); // she is awake
  await p.tap('#waking-btn'); await p.waitForTimeout(300); // back-to-sleep sheet, with the way out
  await shot('sheet');
  await p.tap('#calm-up'); await p.waitForTimeout(500);
  ok('"stayed up" in the waking sheet ends the sleep', /Toca cuando se duerma/.test(await p.textContent('#sleep-sub')), await p.textContent('#sleep-sub'));
  ok('and the waking button goes away', !(await p.isVisible('#waking-btn')));
});
// daytime nap running: no button
await run('day', at(22, 14), [{ id: 'a', type: 'sleep', start: at(22, 13, 30), end: null }], '?wakings=1', async (p) => { ok('no button during a nap', !(await p.isVisible('#waking-btn'))); });
await b.close(); srv.close(); process.exit(done() ? 1 : 0);
