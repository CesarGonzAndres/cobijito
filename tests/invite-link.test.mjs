import { inviteUrl, WEB_URL, parseInviteCode } from '../public/invite-link.js';
const L = (u) => { const x = new URL(u); return { protocol: x.protocol, hostname: x.hostname, origin: x.origin, pathname: x.pathname }; };
const cases = [
  ['https://cesargonzandres.github.io/cobijito/', WEB_URL + '?join=ABC'],
  ['https://cesargonzandres.github.io/baby-tracker/cobijito/', WEB_URL + '?join=ABC'],
  ['https://cesargonzandres.github.io/baby-tracker/', WEB_URL + '?join=ABC'],
  ['https://cobijito.veriox.cl/', 'https://cobijito.veriox.cl/?join=ABC'],
  ['capacitor://localhost/', WEB_URL + '?join=ABC'],
  ['http://localhost:8080/', WEB_URL + '?join=ABC'],
  ['https://app.example.com/x/', 'https://app.example.com/x/?join=ABC'],
];
let bad = 0;
for (const [u, want] of cases) { const got = inviteUrl(L(u), 'ABC'); if (got !== want) { console.log('FAIL', u, got); bad++; } }
for (const [i, w] of [[WEB_URL + '?join=ab3d5fgh7k', 'AB3D5FGH7K'], ['  ab3d-5fgh 7k ', 'AB3D5FGH7K'], ['Únete: https://x.app/cobijito/?join=AB3D5FGH7K&z=1 gracias', 'AB3D5FGH7K'], ['', ''], [null, '']]) if (parseInviteCode(i) !== w) { console.log('FAIL parse', i, parseInviteCode(i)); bad++; }
if (WEB_URL !== 'https://cobijito.veriox.cl/') { console.log('FAIL url'); bad++; }
if (WEB_URL.includes('baby-tracker')) { console.log('FAIL old url'); bad++; }
console.log(bad ? `FAIL (${bad})` : 'ok: invite link');
process.exit(bad ? 1 : 0);
