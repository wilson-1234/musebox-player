const CACHE_NAME = '__BUILD_CACHE_VERSION__';
const PRECACHE_LIST = /*__PRECACHE_MANIFEST__*/[];

function resolvePrecacheUrls() {
  const scope = self.registration.scope;
  const defaults = [
    './',
    './index.html',
    './icon.svg',
    './icon-192.png',
    './icon-512.png',
    './manifest.webmanifest',
  ];
  const list = PRECACHE_LIST.length > 0 ? PRECACHE_LIST : defaults;
  return Array.from(new Set(list.map((rel) => new URL(rel, scope).href)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        const urls = resolvePrecacheUrls();
        // 逐批寫入快取，確保單一資源暫時失敗不影響整體離線安裝
        await Promise.allSettled(
          urls.map((u) =>
            fetch(u, { cache: 'reload' }).then((res) => {
              if (res.ok) return cache.put(u, res);
            })
          )
        );
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const fallbackIndex = new URL('index.html', self.registration.scope).href;
  const isHashedAsset = url.pathname.includes('/assets/');

  // 帶雜湊的 JS/CSS 靜態資源採用 Cache-First，離線與開啟速度最快
  if (isHashedAsset) {
    event.respondWith(
      caches.match(event.request).then(
        (cached) =>
          cached ||
          fetch(event.request).then((res) => {
            if (res && res.status === 200) {
              const clone = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(event.request, clone));
            }
            return res;
          })
      )
    );
    return;
  }

  // HTML 導覽與入口採用 Network-First，斷網離線時立即退回本地快取
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(async () => {
        const exact = await caches.match(event.request, { ignoreSearch: true });
        if (exact) return exact;
        const indexMatch = await caches.match(fallbackIndex, { ignoreSearch: true });
        return indexMatch || Response.error();
      })
  );
});
