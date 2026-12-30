// Service Worker: macht die App offline startfähig und holt Updates automatisch.
// App-Dateien: zuerst Netz (frisch von GitHub Pages), bei Funkloch aus dem Cache.
// Firebase-Bibliothek (versionierte URLs): aus dem Cache, sonst Netz.
// Unter derselben Adresse liegen weitere Apps. Deshalb nur eigene Caches (Präfix) aufräumen
// und fehlende App-Dateien bei jedem Start ergänzen, falls eine andere App den Cache gelöscht hat.
const PREFIX = 'rt-';
const CACHE = PREFIX + 'v2-7';
const SHELL = [
  './',
  './index.html',
  './app.js',
  './firebase-config.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function heal() {
  const cache = await caches.open(CACHE);
  await Promise.all(SHELL.map(async (u) => { if (!(await cache.match(u))) await cache.add(u).catch(() => {}); }));
}

function timeout(ms) {
  return new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await Promise.race([fetch(req, { cache: 'no-cache' }), timeout(4000)]);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const shell = await cache.match('./index.html');
      if (shell) return shell;
    }
    throw err;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && res.ok) cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (req.mode === 'navigate') e.waitUntil(heal());
    e.respondWith(networkFirst(req));
  } else if (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    e.respondWith(cacheFirst(req));
  }
  // Alles andere (Firestore, Anmeldung) läuft direkt, Firestore hat einen eigenen Offline-Speicher.
});
