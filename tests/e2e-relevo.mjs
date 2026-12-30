// Night shifts: split the night, hand over, what the other parent reads, and who never sees any of it. Two phones = two browsers with the same invented data.
// Usage: node tests/e2e-relevo.mjs [--shots dir]
import { serveLocal, launch, phone, reporter } from './lib/harness.mjs';
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const srv = serveLocal('relevo'); const b = await launch(); const { ok, done } = reporter();
const real = (a) => a.filter((x) => !/sentry|ERR_TUNNEL|ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(x));
const at = (d, h, m = 0) => Date.UTC(2027, 0, d, h + 3, m); // Santiago clock (UTC-3)
const night = [
  { id: 'n', type: 'sleep', start: at(6, 20, 40), end: null }, { id: 'w', type: 'waking', start: at(7, 1, 5), end: at(7, 1, 40), calm: 'fed' },
  { id: 'f', type: 'bottle', ml: 120, start: at(7, 1, 15), end: at(7, 1, 15) }, { id: 'd', type: 'diaper', kind: 'pee', start: at(7, 1, 10), end: at(7, 1, 10) }];
const plan = { on: true, from: '22:00', slots: ['mama', 'mama', 'papa', 'papa'] };
const open = async (now, ls = {}, dir = 'relevo') => {
  const r = await phone(b, { shots: shots && `${shots}/${dir}` });
  await r.page.clock.setFixedTime(now);
  const seed = { lang: 'es', relevo: '1', 'bt-role': 'mama', 'bt-partner': 'Tom', 'bt-events': JSON.stringify(night), 'bt-settings': JSON.stringify({ babyName: 'Emma', birthDate: '2026-06-10' }), ...Object.fromEntries(Object.entries(ls).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])) };
  await r.page.addInitScript((x) => { if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); for (const k in x) localStorage.setItem(k, x[k]); } }, seed);
  await r.page.goto(srv.url); await r.page.waitForTimeout(700); return r;
};
const shiftsOf = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('bt-shifts')));
const reach = async (p, label) => { const nav = (await p.locator('nav').boundingBox()).y; for (const ty of ['sleep', 'food', 'diaper']) { const x = await p.locator(`.tile[data-type=${ty}]`).boundingBox(); ok(`${label}: ${ty} is on screen without scrolling (${Math.round(x.y)}–${Math.round(x.y + x.height)}, bar at ${Math.round(nav)})`, x.y + 60 <= nav, JSON.stringify(x)); } };

let handed;
{ // she splits the night, then hands over at 1:50
  const { page: p, problems, shot, ctx } = await open(at(7, 1, 50));
  ok('nothing about shifts on Home until they split the night', await p.isHidden('#turn') && await p.isHidden('#relay'));
  await p.tap('#more > summary'); await p.tap('#shift-entry'); await p.waitForTimeout(200);
  ok('the entry leads to Settings', await p.isVisible('#set-shifts'));
  await p.check('#set-shifts'); await p.waitForTimeout(200);
  ok('four stretches, four hours each', (await p.locator('#shifts-plan .sh-slot').count()) === 4 && /Tom duerme 4 h/.test(await p.textContent('.sh-rest')));
  await shot('1-planner');
  await p.tap('#shifts-plan [data-i="1"]'); ok('tapping a stretch passes it to the other one', (await shiftsOf(p)).slots.join() === 'mama,papa,papa,papa');
  await p.tap('#shifts-plan [data-i="1"]');
  await p.tap('nav [data-view=home]'); await p.waitForTimeout(200);
  ok('Home says whose shift it is and until when', /Tu turno/.test(await p.textContent('#turn')) && /hasta las 02:00/.test(await p.textContent('#turn')), await p.textContent('#turn'));
  await shot('2-my-shift'); await reach(p, 'my shift');
  await p.tap('#turn-btn'); await p.waitForTimeout(300);
  ok('one tap hands over', /Turno de Tom/.test(await p.textContent('#turn')) && (await shiftsOf(p)).last.to === 'papa', await p.textContent('#turn'));
  handed = await shiftsOf(p);
  await p.tap('#undo'); await p.waitForTimeout(300); ok('and it can be undone', /Tu turno/.test(await p.textContent('#turn')) && (await shiftsOf(p)).last === null);
  await p.tap('nav [data-view=summary]'); await p.waitForTimeout(300);
  ok('Resumen shows the night as a quilt', (await p.locator('.quilt .patch').count()) === 4 && /4h 25m/.test(await p.textContent('.quilt-card')), await p.textContent('.quilt-card'));
  await shot('3-quilt'); ok('the log was not touched', (await p.evaluate(() => JSON.parse(localStorage.getItem('bt-events')).length)) === 4);
  ok('no errors (handing over)', real(problems).length === 0, real(problems).join(' | ')); await ctx.close();
}
{ // the other phone, a minute later
  const { page: p, problems, shot, ctx } = await open(at(7, 1, 51), { 'bt-role': 'papa', 'bt-partner': 'Ana', 'bt-shifts': handed });
  const txt = await p.textContent('#relay');
  ok('the other one reads the three lines', await p.isVisible('#relay') && /Te toca con Emma/.test(txt) && /01:15, 120 ml/.test(txt) && /01:10, pipí/.test(txt) && /Duerme desde las 01:40/.test(txt), txt);
  ok('and who handed over', /Ana te pasó el turno a las 01:50/.test(txt), txt);
  await shot('4-handover'); await reach(p, 'hand-over card');
  await p.tap('#relay-ok'); await p.waitForTimeout(200);
  ok('read once, Home comes back', await p.isHidden('#relay') && /Tu turno/.test(await p.textContent('#turn')) && await p.isVisible('#sky-center'));
  await p.reload(); await p.waitForTimeout(600); ok('and it does not come back on reopening', await p.isHidden('#relay'));
  ok('no errors (receiving)', real(problems).length === 0, real(problems).join(' | ')); await ctx.close();
}
{ // nobody pressed anything: at 2:00 the plan does it
  const { page: p, ctx } = await open(at(7, 2, 30), { 'bt-role': 'papa', 'bt-partner': 'Ana', 'bt-shifts': plan });
  ok('forgot to hand over: the plan passes it at 2:00', /tu turno empezó a las 02:00/.test(await p.textContent('#relay')), await p.textContent('#relay')); await ctx.close();
}
{ // the one who should be sleeping got up
  const { page: p, ctx } = await open(at(7, 2, 30), { 'bt-shifts': plan });
  ok('the other one sees whose shift it is', /Turno de Tom/.test(await p.textContent('#turn')) && await p.isHidden('#relay'));
  await p.tap('#turn-btn'); await p.waitForTimeout(300); ok('and can take it, with no card to herself', /Tu turno/.test(await p.textContent('#turn')) && await p.isHidden('#relay')); await ctx.close();
}
for (const [label, now, ls] of [
  ['by day', at(7, 15), { 'bt-shifts': plan }], ['switched off', at(7, 2, 30), { relevo: '0', 'bt-shifts': plan }],
  ['grandmother or nanny', at(7, 2, 30), { 'bt-role': 'cuidador', 'bt-shifts': plan }], ['only one parent yet', at(7, 2, 30), { 'bt-partner': '', 'bt-shifts': plan }]]) {
  const { page: p, problems, ctx } = await open(now, ls);
  ok(`${label}: Home as always`, await p.isHidden('#turn') && await p.isHidden('#relay') && await p.isVisible('#dayclock')); ok(`${label}: no errors`, real(problems).length === 0, real(problems).join(' | ')); await ctx.close();
}
await b.close(); srv.close(); process.exit(done() ? 1 : 0);
