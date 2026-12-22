/*
 * BidForge AI service worker.
 *
 * Its only jobs are to make the app installable and to show a friendly page when the server can't
 * be reached. It keeps NOTHING private:
 *   - Pages and /api/ responses always come from the network and are never stored, so bid data,
 *     prices and documents never land in the phone's cache and nothing is left behind on sign-out.
 *   - Only public build files are cached: /_next/static/ (scripts, styles and fonts whose names
 *     change with every build), the app icons and the offline page.
 * Bump CACHE when this file changes; old caches are removed on activation.
 */
const CACHE = 'bidforge-static-v1';
const OFFLINE_URL = '/offline.html';
const PRECACHE = [OFFLINE_URL, '/icons/icon-192.png', '/icons/icon-512.png'];

/** Public files that are safe to keep. Everything else goes straight to the network. */
function isPublicStatic(url) {
  return (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === OFFLINE_URL
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    // Always the live page. Only when the server can't be reached at all, show the offline page.
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  if (isPublicStatic(url)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok && response.type === 'basic') {
              const copy = response.clone();
              caches.open(CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
  }
});
