// Eerst het netwerk, zodat een update meteen doorkomt; de kopie is voor offline.
const KOPIE = 'hartjesjacht-2';
const BESTANDEN = ['./', 'stijl.css', 'app.js', 'spel.js', 'kaarten.js', 'host.js', 'net.js', 'tiktok.js', 'vendor/peerjs.min.js', 'manifest.webmanifest', 'icons/icoon.svg', 'icons/180.png', 'icons/192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(KOPIE).then(c => c.addAll(BESTANDEN)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('hartjesjacht-') && n !== KOPIE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(a => {
    if (a.ok) { const k = a.clone(); e.waitUntil(caches.open(KOPIE).then(c => c.put(e.request, k))); }
    return a;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error()));
});
