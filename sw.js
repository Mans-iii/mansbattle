// Offline copy of the app. Raise VERSION whenever any file changes.
const PREFIX = 'mansbattle-';
const VERSION = `${PREFIX}10`;
const FILES = ['./', './styles.css', './app.js', './bodymap.js', './bodyart.js', './body.js', './engine.js', './store.js', './coach.js', './content.js',
  './manifest.webmanifest', './icon.svg', './icon-180.png', './icon-512.png',
  './human/index.js', './human/bodies.js', './human/exercises.js', './human/motion.js', './human/skeleton.js', './human/shape.js', './human/stage.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) =>
    cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter((key) => key.startsWith(PREFIX) && key !== VERSION);
    await Promise.all(old.map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const page = request.mode === 'navigate';
    const hit = await cache.match(page ? './' : request);
    return hit || fetch(request);
  })());
});
