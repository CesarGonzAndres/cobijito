// Network-first for app files so updates show up right away; cache as offline fallback.
const CACHE = 'bt-v3';
self.addEventListener('install', (e) => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
// The Firebase SDK comes from Google's CDN under a version number, so a file never changes: keep it, so the app can open with no signal.
const SDK = 'https://www.gstatic.com/firebasejs/';
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'GET' && url.href.startsWith(SDK)) {
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(e.request)) || fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; })));
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/__/')) return;
  // no-store: GitHub Pages sends max-age=600, so without it a reload right after a deploy could still get the old files from the HTTP cache
  e.respondWith(fetch(e.request, { cache: 'no-store' }).then((r) => {
    const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request)));
});
// Tapping the nap alert opens the app.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => (cs[0] ? cs[0].focus() : self.clients.openWindow('./'))));
});
