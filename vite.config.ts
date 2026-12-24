import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

function offlineShell(base: string): Plugin {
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
      const worker = readFileSync(new URL('./pwa/offline-worker.js', import.meta.url), 'utf8');
      for (const fileName of ['recover.html', 'recover.js']) {
        const source = readFileSync(
          new URL(`./pwa/${fileName}`, import.meta.url),
          'utf8',
        ).replaceAll('%BASE_URL%', base);
        this.emitFile({ type: 'asset', fileName, source });
      }
      const files = Object.keys(bundle)
        .filter((path) => !path.endsWith('.map'))
        .sort();
      const hash = createHash('sha256');
      for (const path of files) {
        const item = bundle[path];
        hash.update(path).update(item.type === 'chunk' ? item.code : item.source);
      }
      hash.update(readFileSync(new URL('./public/favicon.svg', import.meta.url)));
      hash.update(worker);
      const flags = files.filter((path) => {
        const asset = bundle[path];
        return (
          asset.type === 'asset' &&
          asset.originalFileNames.some((name) => name.includes('flag-icons/flags/'))
        );
      });
      const flagSet = new Set(flags);
      const shell = {
        release: hash.digest('hex').slice(0, 16),
        files: [
          ...files.filter(
            (path) =>
              !['index.html', 'recover.html', 'recover.js'].includes(path) && !flagSet.has(path),
          ),
          'favicon.svg',
        ],
        flags,
      };
      this.emitFile({
        type: 'asset',
        fileName: 'offline.js',
        source: `self.workTimerOffline = ${JSON.stringify(shell)};\n${worker}`,
      });
    },
  };
}

function previewMetadata(origin: string | undefined): Plugin {
  if (!origin) throw new Error('Set WORKTIMER_PREVIEW_ORIGIN to the HTTPS origin of the Preview.');
  const site = new URL(origin);
  if (site.protocol !== 'https:' || site.href !== `${site.origin}/`)
    throw new Error('WORKTIMER_PREVIEW_ORIGIN must be an HTTPS origin without a path.');

  const title = 'WorkTimer 2.0 — Preview';
  const description =
    'Track your work time. Manage your history. Understand your working patterns.';
  const image = new URL('open-graph.png', site).href;
  const alt = 'WorkTimer 2.0. Your time. Your control.';
  const openGraph = {
    title,
    description,
    image,
    'image:width': '1200',
    'image:height': '630',
    'image:alt': alt,
    type: 'website',
    site_name: 'WorkTimer 2.0',
    url: site.href,
  };
  const twitter = { card: 'summary_large_image', title, description, image, 'image:alt': alt };

  return {
    name: 'worktimer-preview',
    apply: 'build',
    transformIndexHtml(html) {
      return {
        html: html.replace('<title>WorkTimer 2.0</title>', `<title>${title}</title>`),
        tags: [
          { tag: 'meta', attrs: { name: 'description', content: description } },
          { tag: 'meta', attrs: { name: 'robots', content: 'noindex' } },
          ...Object.entries(openGraph).map(([key, content]) => ({
            tag: 'meta',
            attrs: { property: `og:${key}`, content },
          })),
          ...Object.entries(twitter).map(([key, content]) => ({
            tag: 'meta',
            attrs: { name: `twitter:${key}`, content },
          })),
        ],
      };
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'open-graph.png',
        source: readFileSync(new URL('./branding/open-graph.png', import.meta.url)),
      });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const preview = mode === 'preview';
  const base = preview ? '/' : '/worktimer-v2/';
  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      preview && command === 'build' && previewMetadata(process.env.WORKTIMER_PREVIEW_ORIGIN),
      offlineShell(base),
    ],
    ...(preview && {
      define: {
        'import.meta.env.VITE_WORKTIMER_AUTH_EMULATOR_URL': 'undefined',
        'import.meta.env.VITE_WORKTIMER_FIRESTORE_EMULATOR_URL': 'undefined',
      },
      build: { outDir: 'dist-preview' },
    }),
    server: { host: '0.0.0.0' },
    preview: { host: '0.0.0.0' },
  };
});
