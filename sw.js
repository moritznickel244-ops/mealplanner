// Offline-Cache. Bei Änderungen an der App VERSION erhöhen.
const VERSION = 'mp-v1';
const FILES = ['./', 'index.html', 'style.css', 'firebase-config.js', 'data.js', 'rezepte.js', 'store.js', 'bon.js', 'app.js',
  'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
// Texterkennung (Tesseract) aus dem Netz einmal laden und danach offline aus dem Cache nehmen
const CDN = ['cdn.jsdelivr.net', 'tessdata.projectnaptha.com'];

self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== 'mp-cdn').map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin === location.origin) {
    // Netzwerk zuerst (damit Updates ankommen), sonst Cache
    e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(VERSION).then(k => k.put(e.request, c)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true })));
  } else if (CDN.includes(url.hostname)) {
    e.respondWith(caches.open('mp-cdn').then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) c.put(e.request, r.clone());
      return r;
    }));
  }
  // Firebase-Verbindungen laufen ohne Service Worker
});
