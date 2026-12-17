/* Familien-Dashboard Service Worker – funktioniert auch unter einem GitHub-Pages-Unterpfad. */

const VERSION = 'familien-dashboard-v135-debug';
const SCOPE = self.registration.scope;

const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.json',
  './data/verschluesselt.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png'
].map((path) => new URL(path, SCOPE).href);

const VERSCHLUESSELT_URL = new URL('./data/verschluesselt.json', SCOPE).href;
const INDEX_URL = new URL('./index.html', SCOPE).href;
const DAT_DATEIEN = [VERSCHLUESSELT_URL];
const CODE_DATEIEN = [
  new URL('./app.js', SCOPE).href,
  new URL('./styles.css', SCOPE).href,
  new URL('./manifest.json', SCOPE).href
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      // Einzeln zwischenspeichern: Eine fehlende Datei darf die Aktualisierung
      // nicht blockieren (sonst bleibt für immer die alte Fassung aktiv).
      .then((cache) => Promise.all(APP_SHELL.map((url) => cache.add(url).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request, fallback) {
  const cache = await caches.open(VERSION);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request) || await cache.match(fallback);
    if (cached) return cached;
    throw error;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok) cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const istDatenDatei = DAT_DATEIEN.includes(url.href);
  const istCodeDatei = CODE_DATEIEN.includes(url.href);
  if (request.mode === 'navigate' || istDatenDatei || istCodeDatei) {
    const ersatz = request.mode === 'navigate' ? INDEX_URL : url.href;
    event.respondWith(networkFirst(request, ersatz));
    return;
  }

  event.respondWith(cacheFirst(request));
});
