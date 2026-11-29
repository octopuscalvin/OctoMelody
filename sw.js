// 網絡優先，斷網時用快取（同其他 Octo project 一樣做法）
const CACHE_NAME = 'octomelody-v6';
const CORE = [
  './', './index.html', './manifest.json', './css/app.css',
  './js/app.js', './js/db.js', './js/pitch.js', './js/recorder.js', './js/recorder-worklet.js',
  './js/synth.js', './js/pwa.js', './js/mascot.js', './js/notation.js', './js/pianoroll.js', './js/export.js',
  './icons/icon-192.png', './icons/icon-512.png', './murmur.txt', './img/octo_open.webp', './img/octo_closed.webp',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith('http')) return;
  e.respondWith(
    // 同源檔案每次都向伺服器確認有冇新版本，避免改完程式電話仲用緊舊檔
    fetch(e.request.url.startsWith(self.location.origin) ? new Request(e.request, { cache: 'no-cache' }) : e.request)
      .then(res => {
        if (res && (res.ok || res.type === 'opaque')) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
