// Service worker: офлайн-кеш оболочки игры.
// При изменении файлов увеличьте версию, чтобы клиенты получили обновление.
const VERSION = 'gemburst-v23';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './manifest.webmanifest',
  './js/game.js',
  './js/places.js',
  './js/scenery.js',
  './assets/places/penguin-walk.webp',
  './assets/places/pip-visit.webp',
  './assets/places/seal-visit.webp',

  './assets/places/lake.webp',
  './assets/places/lamp.webp',
  './assets/places/lotus.webp',
  './assets/places/penguin.webp',
  './assets/places/picnic.webp',
  './assets/places/pip.webp',
  './assets/places/room.webp',
  './assets/places/rug.webp',
  './assets/places/seal.webp',
  './assets/places/spa.webp',
  './assets/places/tea.webp',
  './assets/places/towels.webp',
  './assets/places/world0.webp',
  './assets/places/world1.webp',
  './assets/places/world10.webp',
  './assets/places/world11.webp',
  './assets/places/world12.webp',
  './assets/places/world13.webp',
  './assets/places/world14.webp',
  './assets/places/world2.webp',
  './assets/places/world3.webp',
  './assets/places/world4.webp',
  './assets/places/world5.webp',
  './assets/places/world6.webp',
  './assets/places/world7.webp',
  './assets/places/world8.webp',
  './assets/places/world9.webp',

  './js/levels.js',
  './js/audio.js',
  './js/gfx.js',
  './js/sim.js',
  './js/hints.js',
  './js/rewards.js',
  './js/events.js',
  './assets/emoji/sparkles.png',
  './assets/emoji/gear.png',
  './assets/emoji/comet.png',
  './assets/emoji/shuffle.png',
  './js/lessons.js',
  './js/kingdom.js',
  './js/calib-worker.js',
  './js/moves-table.js',
  './js/sky.js',
  './assets/bg/back.webp',
  './assets/bg/front.webp',
  './assets/emoji/bolt.png',
  './assets/emoji/bomb.png',
  './assets/emoji/bulb.png',
  './assets/emoji/castle.png',
  './assets/emoji/chains.png',
  './assets/emoji/clover.png',
  './assets/emoji/coin.png',
  './assets/emoji/crown.png',
  './assets/emoji/fire.png',
  './assets/emoji/gem.png',
  './assets/emoji/gift.png',
  './assets/emoji/grapes.png',
  './assets/emoji/heart.png',
  './assets/emoji/heli.png',
  './assets/emoji/key.png',
  './assets/emoji/lock.png',
  './assets/emoji/moneybag.png',
  './assets/emoji/mute.png',
  './assets/emoji/package.png',
  './assets/emoji/party.png',
  './assets/emoji/rocket.png',
  './assets/emoji/speaker.png',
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
  event.waitUntil(caches.open(VERSION).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
  // cache: 'reload' — мимо HTTP-кеша, иначе новая версия может записать старые файлы
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Код и разметка (html/js/css/manifest) — сначала из сети (обновления приходят сразу), без сети — из кеша.
// Картинки и шрифты — сразу из кеша, в фоне обновляем.
const SHELL = /\.(js|css|webmanifest|html)$|\/$/;

self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const shell = req.mode === 'navigate' || SHELL.test(url.pathname);
  event.respondWith(
    caches.open(VERSION).then(async cache => {
      const network = fetch(req, { cache: 'no-cache' })
        .then(res => { if (res && res.ok) cache.put(req, res.clone()); return res; })
        .catch(() => null);
      if (shell) {
        // ждём сеть не дольше 3 с, потом отдаём кеш
        const timeout = new Promise(r => setTimeout(() => r(null), 3000));
        const res = await Promise.race([network, timeout]);
        if (res && res.ok) return res;
        const cached = await cache.match(req, { ignoreSearch: true }) ||
          (req.mode === 'navigate' ? await cache.match('./index.html') : null);
        if (cached) { event.waitUntil(network); return cached; }
        return (await network) || new Response('', { status: 504 });
      }
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) { event.waitUntil(network); return cached; }
      return (await network) || new Response('', { status: 504 });
    })
  );
});
