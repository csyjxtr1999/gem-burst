// Service worker: офлайн-кеш оболочки игры.
// При изменении файлов увеличьте версию, чтобы клиенты получили обновление.
const VERSION = 'gemburst-v6';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './manifest.webmanifest',
  './js/game.js',
  './js/levels.js',
  './js/audio.js',
  './js/gfx.js',
  './js/sim.js',
  './js/calib-worker.js',
  './js/moves-table.js',
  './js/sky.js',
  './assets/bg/back.webp',
  './assets/bg/front.webp',
  './assets/emoji/bolt.png',
  './assets/emoji/bomb.png',
  './assets/emoji/bow.png',
  './assets/emoji/clover.png',
  './assets/emoji/coin.png',
  './assets/emoji/crown.png',
  './assets/emoji/firecracker.png',
  './assets/emoji/gear.png',
  './assets/emoji/gem.png',
  './assets/emoji/gift.png',
  './assets/emoji/grapes.png',
  './assets/emoji/hammer.png',
  './assets/emoji/heart.png',
  './assets/emoji/heli.png',
  './assets/emoji/ice.png',
  './assets/emoji/lock.png',
  './assets/emoji/music.png',
  './assets/emoji/package.png',
  './assets/emoji/party.png',
  './assets/emoji/rainbow.png',
  './assets/emoji/rocket.png',
  './assets/emoji/shuffle.png',
  './assets/emoji/sparkles.png',
  './assets/emoji/star.png',
  './assets/emoji/tangerine.png',
  './assets/emoji/trophy.png',
  './assets/fonts/nunito-cyrillic.woff2',
  './assets/fonts/nunito-latin.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Stale-while-revalidate: мгновенно отдаём из кеша, в фоне обновляем
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(VERSION).then(async cache => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const network = fetch(req)
        .then(res => { if (res && res.ok) cache.put(req, res.clone()); return res; })
        .catch(() => null);
      if (cached) { event.waitUntil(network); return cached; }
      const res = await network;
      if (res) return res;
      if (req.mode === 'navigate') return cache.match('./index.html');
      return new Response('', { status: 504 });
    })
  );
});
