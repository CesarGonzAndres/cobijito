// First steps of a new person (welcome, sign-in, baby, invitation) and, above all, who must NOT see them: anyone already using the app.
// Usage: node tests/e2e-welcome.mjs [--shots dir]
import { serveLocal, launch, phone, reporter } from './lib/harness.mjs';
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const srv = serveLocal('welcome'); const b = await launch(); const { ok, done } = reporter();
const real = (a) => a.filter((x) => !/sentry|ERR_TUNNEL|ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(x));
const start = async (ls, query = '') => {
  const r = await phone(b, { shots: shots && `${shots}/welcome` });
  await r.page.addInitScript((x) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); for (const k in x) localStorage.setItem(k, x[k]); } }, { lang: 'es', ...ls });
  await r.page.goto(srv.url + query); await r.page.waitForTimeout(700); return r;
};
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

{ // a new person, from zero to Home
  const { page: p, problems, shot, ctx } = await start({ 'bt-new': '1' });
  ok('a new person sees the welcome first', await p.isVisible('#welcome') && await p.isHidden('#login') && await p.isHidden('#app'));
  await shot('1-hello'); ok('welcome fits the phone', await fits(p));
  await p.tap('#btn-start'); await p.waitForTimeout(200);
  ok('then the sign-in, with the terms still unticked', await p.isVisible('#login') && !(await p.isChecked('#consent')));
  await shot('2-login');
  await p.tap('#btn-login'); await p.waitForTimeout(200);
  ok('sign-in still asks for the terms', await p.isVisible('#login') && /casilla/.test(await p.textContent('#login-error')));
  await p.check('#consent'); await p.tap('#btn-login'); await p.waitForTimeout(400);
  ok('then the baby', await p.isVisible('#fam-new') && await p.isHidden('#fam-join'));
  await p.fill('#fam-baby', 'Emma'); await p.fill('#fam-birth', '2026-06-10'); await p.tap('#fam-feed [data-v=m]');
  await p.tap('#btn-create'); await p.waitForTimeout(200);
  ok('it does not guess who you are', await p.isVisible('#fam-new') && /mamá o papá/.test(await p.textContent('#fam-error')));
  await p.tap('#fam-role [data-v=mama]'); await shot('3-baby'); ok('baby step fits the phone', await fits(p));
  await p.tap('#btn-create'); await p.waitForTimeout(400);
  ok('then the code for the other parent', await p.isVisible('#fam-invite-step') && /papá/.test(await p.textContent('#wc-code-role')) && /\w{5}/.test(await p.textContent('#wc-code')));
  await shot('4-invite');
  await p.tap('#btn-wc-later'); await p.waitForTimeout(500);
  ok('and Home, with the name and age saved', await p.isVisible('#app') && /Emma/.test(await p.textContent('#baby-name')) && /\d/.test(await p.textContent('#baby-age')));
  await p.tap('.tile[data-type=food]'); await p.waitForTimeout(250);
  ok('food opens on the bottle, as answered', await p.isVisible('#sheet [data-ml="90"]'));
  await p.reload(); await p.waitForTimeout(700);
  ok('next time it opens straight on Home', await p.isVisible('#app') && await p.isHidden('#welcome') && await p.isHidden('#family'));
  ok('no errors (new person)', real(problems).length === 0, real(problems).join(' | ')); await ctx.close();
}
{ // invited by link: lands on the code, already filled in
  const { page: p, ctx } = await start({ 'bt-new': '1' }, '?join=ABCDE23456');
  await p.tap('#btn-start'); await p.check('#consent'); await p.tap('#btn-login'); await p.waitForTimeout(400);
  ok('an invited parent goes to the code, already there', await p.isVisible('#fam-join') && (await p.inputValue('#fam-code')) === 'ABCDE23456');
  await p.tap('#btn-join'); await p.waitForTimeout(500); ok('joining opens Home', await p.isVisible('#app')); await ctx.close();
}
{ // the family that already uses it: nothing in between, nothing lost
  const ev = [{ id: 'a', type: 'bottle', ml: 120, start: Date.now() - 36e5, end: Date.now() - 36e5, by: 'Ana' }];
  const { page: p, ctx } = await start({ 'bt-events': JSON.stringify(ev), 'bt-settings': JSON.stringify({ babyName: 'Emma' }) });
  ok('someone signed in never sees the welcome', await p.isVisible('#app') && await p.isHidden('#welcome') && await p.isHidden('#family'));
  ok('and the log is untouched', (await p.evaluate(() => JSON.parse(localStorage.getItem('bt-events')).length)) === 1 && /120/.test(await p.textContent('#food-sub'))); await ctx.close();
}
{ // used before on this phone, signed out: straight to the sign-in
  const { page: p, ctx } = await start({ 'bt-new': '1', 'bid:fam1': 'k1' });
  ok('signed out after using it: sign-in, not the welcome', await p.isVisible('#login') && await p.isHidden('#welcome')); await ctx.close();
}
await b.close(); srv.close(); process.exit(done() ? 1 : 0);
