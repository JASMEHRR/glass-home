/* Keeps Glass Home's own files in this browser, so it opens on bad hotel Wi-Fi and with no internet at all (your own
   videos still play). Pages and scripts: the newest when the network answers within 3 seconds, else the kept copy.
   Pictures and fonts: the kept copy first. Everything else (Ascend's API, Firestore, Stremio) is left alone. */
'use strict';
const V = 'glass-home-__BUILD__';
const FILES = __FILES__;
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('glass-home-') && k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const mine = u.origin === location.origin && u.pathname.startsWith('/tv/home/') && !/\.zip$/.test(u.pathname), font = /(^|\.)(fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(u.hostname);
  if (!mine && !font) return;
  const keep = (r) => { if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(V).then((c) => c.put(e.request, copy)); } return r; };
  if (font || /\.(jpg|webp|png)$/.test(u.pathname)) { e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then(keep))); return; }
  const kept = () => caches.match(e.request, { ignoreSearch: true });
  e.respondWith(new Promise((done, fail) => {
    const late = setTimeout(() => kept().then((r) => { if (r) done(r); }), 3000);
    fetch(e.request).then((r) => { clearTimeout(late); done(keep(r)); }, () => { clearTimeout(late); kept().then((r) => (r ? done(r) : fail(new Error('offline')))); });
  }));
});
