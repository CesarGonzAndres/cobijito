// Link inside the invite message. Never built from a stale install path (old /baby-tracker/ copies) or from the native
// shell (capacitor://localhost): the public web address is the one that works for the other parent.
export const WEB_URL = 'https://cesargonzandres.github.io/cobijito/';
export function inviteUrl(loc, code) {
  const own = /^https?:$/.test(loc.protocol) && loc.hostname !== 'localhost' && loc.hostname !== '127.0.0.1' && loc.hostname !== 'cesargonzandres.github.io';
  const base = own ? loc.origin + loc.pathname : WEB_URL; // custom/staging domain keeps its own address
  return base + '?join=' + encodeURIComponent(code);
}
