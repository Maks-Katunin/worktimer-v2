const scope = new URL(self.registration.scope);
const shellPrefix = `worktimer-v2-offline-shell:${scope.pathname}:`;
const { release, files, flags } = self.workTimerOffline;
const shellCache = shellPrefix + release;
const flagCache = 'worktimer-v2-flag-assets';
const assetUrls = new Set(files.map((path) => new URL(path, scope).href));
const flagUrls = new Set(flags.map((path) => new URL(path, scope).href));
const indexPath = new URL('index.html', scope).pathname;
const recoveryUrl = new URL('recover.html', scope).href;

async function cacheShell() {
  const response = await fetch(scope.href, { cache: 'reload' });
  if (
    !response.ok ||
    new URL(response.url).origin !== scope.origin ||
    !response.headers.get('content-type')?.startsWith('text/html')
  ) {
    throw new Error('Expected a same-origin HTML app shell');
  }

  // A cached redirect response cannot be returned for a manual-redirect navigation.
  const headers = new Headers(response.headers);
  headers.delete('content-encoding');
  headers.delete('content-length');
  headers.delete('vary');
  const html = new Response(response.body, { status: response.status, headers });
  const cache = await caches.open(shellCache);
  await cache.addAll(files.map((path) => new Request(new URL(path, scope), { cache: 'reload' })));
  await cache.put(scope.href, html);
}

self.addEventListener('install', (event) => {
  event.waitUntil(cacheShell());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(shellPrefix) && key !== shellCache)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data !== 'worktimer:recover' || !event.ports[0]) return;
  event.ports[0].postMessage('worktimer:ready');
  event.waitUntil(self.skipWaiting());
});

function cached(request, cacheName) {
  return caches.match(request, { cacheName, ignoreVary: true }).catch(() => undefined);
}

async function navigate(request) {
  let response;
  try {
    response = await fetch(request, { cache: 'no-cache', signal: AbortSignal.timeout(4000) });
    if (response.ok || response.type === 'opaqueredirect') return response;
  } catch {
    // An offline launch uses the complete shell installed with this worker.
  }

  const html = await cached(scope.href, shellCache);
  return (
    html ??
    response ??
    new Response(
      `<!doctype html><meta charset="utf-8"><title>WorkTimer 2.0</title>
    <p>Reconnect to load WorkTimer. Подключитесь к интернету, чтобы открыть WorkTimer.</p>
    <a href="${recoveryUrl}">Recover WorkTimer / Восстановить WorkTimer</a>`,
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    )
  );
}

async function loadFlag(request) {
  const hit = await cached(request, flagCache);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) {
    const copy = response.clone();
    await caches
      .open(flagCache)
      .then((cache) => cache.put(request, copy))
      .catch(() => undefined);
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== scope.origin) return;
  if (request.mode === 'navigate') {
    if (url.pathname === scope.pathname || url.pathname === indexPath) {
      event.respondWith(navigate(request));
    }
  } else if (flagUrls.has(url.href)) {
    event.respondWith(loadFlag(request));
  } else if (assetUrls.has(url.href)) {
    event.respondWith(cached(request, shellCache).then((hit) => hit ?? fetch(request)));
  }
});
