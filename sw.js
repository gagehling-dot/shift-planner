// Offline support: always try the network first (so updates show up right away),
// and fall back to the last saved copy when there is no connection.
const CACHE = 'shift-planner';
const VERSION = 3; // bump to make phones pick up a changed service worker

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    // no-cache: always ask GitHub whether the file changed (it allows 10-minute-old copies otherwise),
    // so a new version shows up the next time the app is opened.
    (req.mode === 'navigate' ? fetch(req.url, { cache: 'no-cache' }) : fetch(req, { cache: 'no-cache' }))
      .then((res) => {
        // (an address with a sign-in code from Google isn't worth keeping)
        if (res.ok && !new URL(req.url).searchParams.has('code')) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html')))
  );
});
