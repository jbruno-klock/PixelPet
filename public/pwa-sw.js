/* PixelPet Studio — Lightweight Offline Service Worker for /pwa/:token */
const SHELL_CACHE = 'pixelpet-pwa-shell-v1';
const DATA_CACHE = 'pixelpet-pwa-data-v1';

const PRECACHE_URLS = [
  '/pwa-icon-192.png',
  '/pwa-icon-512.png',
  '/pwa-icon-maskable-512.png',
  '/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const validCaches = new Set([SHELL_CACHE, DATA_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => (validCaches.has(key) ? Promise.resolve() : caches.delete(key)))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type === 'CACHE_SPRITES' && Array.isArray(data.urls)) {
    const urls = data.urls
      .filter((u) => typeof u === 'string' && u.trim().length > 0)
      .slice(0, 120);
    if (urls.length === 0) return;

    event.waitUntil(
      caches.open(DATA_CACHE).then((cache) =>
        Promise.allSettled(
          urls.map(async (url) => {
            try {
              const res = await fetch(url, { mode: 'cors', credentials: 'same-origin' });
              if (res && res.ok) {
                await cache.put(url, res.clone());
              }
            } catch {
              // Ignore individual offline or CORS fetch failures
            }
          })
        )
      )
    );
  }
});

function isPwaApiRequest(url) {
  return (
    url.origin === self.location.origin &&
    (url.pathname === '/api/pwa/pet' || url.pathname === '/api/pwa/manifest')
  );
}

function isSpriteOrStaticAsset(url) {
  if (url.pathname.startsWith('/demo-pets/')) return true;
  if (url.pathname.startsWith('/assets/')) return true;
  if (/\.(png|jpg|jpeg|webp|svg|woff2?)$/i.test(url.pathname)) return true;
  if (url.pathname.includes('/storage/v1/object/sign/')) return true;
  return false;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Only handle http(s) requests
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // 1. Dynamic PWA API endpoints: network-first with offline cache fallback
  if (isPwaApiRequest(url)) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            void caches.open(DATA_CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // 2. Navigation requests to /pwa/*: network-first with cached app shell fallback
  if (req.mode === 'navigate' && url.origin === self.location.origin && url.pathname.startsWith('/pwa/')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            void caches.open(SHELL_CACHE).then((cache) => cache.put('/pwa-shell-fallback', copy));
          }
          return res;
        })
        .catch(async () => {
          const cachedShell = await caches.match('/pwa-shell-fallback');
          if (cachedShell) return cachedShell;
          const rootShell = await caches.match('/');
          return rootShell || new Response('Offline — reconecte-se para abrir seu PixelPet.', { status: 503 });
        })
    );
    return;
  }

  // 3. Sprite PNGs & built static assets: cache-first with background refresh
  if (isSpriteOrStaticAsset(url)) {
    event.respondWith(
      caches.open(DATA_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        const networkPromise = fetch(req)
          .then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              void cache.put(req, res.clone());
            }
            return res;
          })
          .catch(() => undefined);

        if (cached) {
          void networkPromise;
          return cached;
        }
        const fresh = await networkPromise;
        return fresh || new Response('', { status: 504 });
      })
    );
  }
});
