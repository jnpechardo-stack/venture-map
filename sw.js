// Offline cache. After changing any app file run: node test/stamp.js (it updates VERSION).
const VERSION = 'venturemap-e6facb12b9';
const FILES = [
  './', 'index.html', 'map.html', 'theme.css', 'scoring.js', 'data.js', 'form.js', 'map.js', 'pwa.js', 'manifest.webmanifest',
  'fonts/fraunces-400.woff2', 'fonts/fraunces-400i.woff2', 'fonts/fraunces-700.woff2', 'fonts/fraunces-900.woff2',
  'fonts/fraunces-400-vi.woff2', 'fonts/fraunces-700-vi.woff2', 'fonts/fraunces-900-vi.woff2',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('venturemap-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Only this app's own cache: other apps on the same github.io address keep theirs.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit || fetch(e.request)));
});
