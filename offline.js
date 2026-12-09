
const version = "worktimer-v2-shell-9c02e29b8377d6a6";
const prefix = "worktimer-v2-shell-";
const scope = new URL(self.registration.scope);
const urls = ["assets/Dialog-BmGFS6xK.js","assets/EntryDetails-CzyRxjwE.js","assets/EntryEditor-CwmSZ6QC.js","assets/Journal-CZY0wya3.js","assets/Pagination-Cjl03BMm.js","assets/Settings-D-04BSb7.js","assets/StatisticsPage-AbEO9nBy.js","assets/index-DaZPbuOS.js","assets/index-a15XhoyM.css","assets/inter-cyrillic-wght-normal-DqGufNeO.woff2","assets/inter-latin-wght-normal-Dx4kXJAl.woff2","assets/x-DsR7E4M-.js","index.html","licenses/inter-OFL.txt","favicon.svg"].map(path => new URL(path, scope).href);
const assets = new Set(urls);
const index = new URL('index.html', scope).href;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache =>
    cache.addAll(urls.map(url => new Request(url, { cache: 'reload' })))
  ));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== version).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== scope.origin) return;
  if (request.mode === 'navigate' && (url.pathname === scope.pathname || url.pathname === new URL(index).pathname)) {
    event.respondWith(caches.open(version).then(async cache => (await cache.match(index)) ?? fetch(request)));
  } else if (assets.has(url.href)) {
    event.respondWith(caches.open(version).then(async cache => (await cache.match(url.href, { ignoreVary: true })) ?? fetch(request)));
  }
});
