// Salud tab (local mode): log measures / vaccine / temperature / medicine, see WHO percentiles, edit + delete, and get the pediatrician PDF.
// Usage: node tests/e2e-health.mjs [--shots dir]
import { readFileSync } from 'node:fs';
import { serveLocal, launch, phone, reporter } from './lib/harness.mjs';
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const srv = serveLocal('health'); const b = await launch(); const { ok, done } = reporter();
const { page: p, problems, shot } = await phone(b, { shots });
const now = Date.UTC(2026, 11, 22, 17, 0); // 22 Dec 2026 14:00 Santiago
await p.clock.setFixedTime(now);
await p.addInitScript(() => { if (!localStorage.getItem('bt-settings')) localStorage.setItem('bt-settings', JSON.stringify({ birthDate: '2026-08-12', sex: 'girl', babyName: 'Maite' })); });
await p.goto(srv.url); await p.waitForTimeout(600);
ok('Salud tab is hidden for families by default', await p.isHidden('#nav-health'));
await p.goto(srv.url + '?health=1'); await p.waitForTimeout(600);
ok('?health=1 shows the Salud tab', await p.isVisible('#nav-health'));
await p.tap('#nav-health'); await p.waitForTimeout(250);
ok('empty state invites to add measures', /Aún no hay medidas/.test(await p.textContent('#health-body')));
await shot('empty');

// check-up: weight + length + head in one go
await p.tap('#hl-add-measure'); await p.waitForTimeout(200);
await p.fill('#hm-at', '2026-12-10T10:00'); await p.fill('#hm-weight', '5.9'); await p.fill('#hm-length', '59'); await p.fill('#hm-head', '40.5'); await p.tap('#hv'); await p.waitForTimeout(300);
await p.tap('#hl-add-measure'); await p.waitForTimeout(200);
await p.fill('#hm-at', '2026-10-12T10:00'); await p.fill('#hm-weight', '4.4'); await p.fill('#hm-length', '54'); await p.fill('#hm-head', '37.5'); await p.tap('#hv'); await p.waitForTimeout(300);
let body = await p.textContent('#health-body');
ok('weight shows the latest value and a WHO percentile', /5\.9 kg|5,9 kg/.test(body) && /percentil \d+/.test(body), body.slice(0, 200));
ok('growth chart is drawn with 5 curves and the baby\'s points', (await p.locator('.hl-chart polyline.c').count()) === 5 && (await p.locator('.hl-chart circle.dot').count()) === 2);
await p.tap('#hl-kinds [data-k=length]'); await p.waitForTimeout(150);
ok('length tab shows cm', /59 cm/.test(await p.textContent('#health-body')));
await shot('growth');

// bad value is refused
await p.tap('#hl-add-measure'); await p.fill('#hm-weight', '900'); await p.tap('#hv');
ok('absurd weight is refused with a message', /Revisa el valor/.test(await p.textContent('#herr')));
await p.tap('#hc'); await p.waitForTimeout(200);

// vaccine with next dose
await p.tap('#hl-add-vaccine'); await p.fill('#hv-name', 'Hexavalente'); await p.fill('#hv-at', '2026-12-15'); await p.fill('#hv-due', '2027-02-15'); await p.tap('#hv'); await p.waitForTimeout(300);
body = await p.textContent('#hl-vac');
ok('vaccine listed with the next dose', /Hexavalente/.test(body) && /Próxima: Hexavalente/.test(body), body);

// temperature: fever note
await p.tap('#hl-add-temp'); await p.fill('#ht-v', '38.4'); await p.tap('#hv'); await p.waitForTimeout(300);
body = await p.textContent('#hl-temp');
ok('38.4 shows the pediatrician note and the value', /38\.4 °C|38,4 °C/.test(body) && /pediatra/.test(body), body);
await p.tap('#hl-add-temp'); await p.fill('#ht-v', '36.6'); await p.tap('#hv'); await p.waitForTimeout(200);

// medicine + "last dose" chip + log again with one tap
await p.tap('#hl-add-med'); await p.fill('#hmd-name', 'Paracetamol'); await p.fill('#hmd-dose', '2,5 ml'); await p.tap('#hv'); await p.waitForTimeout(300);
ok('medicine chip says when the last dose was', /Paracetamol · 2,5 ml/.test(await p.textContent('#hl-med')) && /Última dosis/.test(await p.textContent('#hl-med')));
await p.tap('.hl-med'); await p.waitForTimeout(200);
ok('tapping the chip prefills name and dose', (await p.inputValue('#hmd-name')) === 'Paracetamol' && (await p.inputValue('#hmd-dose')) === '2,5 ml');
await p.tap('#hv'); await p.waitForTimeout(300);
ok('second dose counted', /2 en 7 días/.test(await p.textContent('#hl-med')));
await shot('all');

// edit + delete
await p.tap('#hl-vac .row'); await p.waitForTimeout(200);
ok('editing opens with the saved name', (await p.inputValue('#hv-name')) === 'Hexavalente');
await p.fill('#hv-note', 'Cesfam Norte'); await p.tap('#hv'); await p.waitForTimeout(300);
ok('edit saved', /Cesfam Norte/.test(await p.textContent('#hl-vac')));
await p.tap('#hl-temp .row >> nth=1'); await p.tap('#hd'); await p.waitForTimeout(300);
ok('delete removes it', (await p.locator('#hl-temp .row').count()) === 1);
// data survives a reload and stays per child
await p.reload(); await p.waitForTimeout(600); await p.tap('#nav-health'); await p.waitForTimeout(200);
ok('records survive a reload', /Hexavalente/.test(await p.textContent('#hl-vac')) && /Paracetamol/.test(await p.textContent('#hl-med')));

// the PDF
const dl = p.waitForEvent('download'); await p.tap('#btn-report'); const d = await dl;
ok('report downloads as a pdf named after the baby', /^cobijito-maite\.pdf$/.test(d.suggestedFilename()), d.suggestedFilename());
const path = await d.path(); const pdf = readFileSync(path, 'latin1');
ok('it is a one-page PDF', pdf.startsWith('%PDF-1.4') && /\/Count 1\b/.test(pdf) && pdf.trimEnd().endsWith('%%EOF'));
ok('it carries the data: name, percentile table, vaccine, medicine', ['Maite', 'Hexavalente', 'Paracetamol', 'Percentil OMS', 'Informe para el pediatra'].every((w) => pdf.includes(w)));
if (shots) { const { writeFileSync } = await import('node:fs'); writeFileSync(shots + '/informe.pdf', readFileSync(path)); }

// English + pounds
await p.tap('nav [data-view=settings]'); await p.selectOption('#set-lang', 'en'); await p.selectOption('#set-unit', 'oz'); await p.tap('#nav-health'); await p.waitForTimeout(250);
body = await p.textContent('#health-body');
ok('English labels and pounds / °F', /Growth/.test(body) && /lb/.test(body), body.slice(0, 160));
ok('no errors', problems.filter((x) => !/sentry|ERR_TUNNEL|ERR_NAME_NOT_RESOLVED|Failed to load resource|gstatic/.test(x)).length === 0, problems.join(' | '));
await b.close(); srv.close(); process.exit(done() ? 1 : 0);
