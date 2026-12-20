import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

function offlineShell(): Plugin {
  const prefix = 'worktimer-v2-shell-';
  const require = createRequire(import.meta.url);
  return {
    name: 'worktimer-offline-shell',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      this.emitFile({
        type: 'asset',
        fileName: 'licenses/inter-OFL.txt',
        source: readFileSync(require.resolve('@fontsource-variable/inter/LICENSE')),
      });
      this.emitFile({
        type: 'asset',
        fileName: 'licenses/flag-icons-MIT.txt',
        source: readFileSync(new URL('./node_modules/flag-icons/LICENSE', import.meta.url)),
      });
      const files = Object.keys(bundle)
        .filter((path) => !path.endsWith('.map'))
        .sort();
      const hash = createHash('sha256');
      for (const path of files) {
        const item = bundle[path];
        hash.update(path).update(item.type === 'chunk' ? item.code : item.source);
      }
      hash.update(readFileSync(new URL('./public/favicon.svg', import.meta.url)));
      const cache = JSON.stringify(prefix + hash.digest('hex').slice(0, 16));
      const flags = files.filter((path) => {
        const asset = bundle[path];
        return (
          asset.type === 'asset' &&
          asset.originalFileNames.some((name) => name.includes('flag-icons/flags/'))
        );
      });
      const flagSet = new Set(flags);
      const paths = JSON.stringify([...files.filter((path) => !flagSet.has(path)), 'favicon.svg']);
      this.emitFile({
        type: 'asset',
        fileName: 'offline.js',
        source: `
const version = ${cache};
const prefix = ${JSON.stringify(prefix)};
const scope = new URL(self.registration.scope);
const urls = ${paths}.map(path => new URL(path, scope).href);
const assets = new Set(urls);
const flags = new Set(${JSON.stringify(flags)}.map(path => new URL(path, scope).href));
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
  } else if (flags.has(url.href)) {
    event.respondWith(caches.open('worktimer-v2-flag-assets').then(async cache => {
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => undefined);
      return response;
    }));
  } else if (assets.has(url.href)) {
    event.respondWith(caches.open(version).then(async cache => (await cache.match(url.href, { ignoreVary: true })) ?? fetch(request)));
  }
});
`,
      });
    },
  };
}

export default defineConfig({
  base: '/worktimer-v2/',
  plugins: [react(), tailwindcss(), offlineShell()],
  server: { host: '0.0.0.0' },
  preview: { host: '0.0.0.0' },
});
