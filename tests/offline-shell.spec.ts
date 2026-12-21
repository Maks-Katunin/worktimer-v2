import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { chromium, expect, test as baseTest, type Page, type TestInfo } from '@playwright/test';

const preview = process.env.WORKTIMER_PWA_BUILD === 'preview';
const scope = preview ? '/' : '/worktimer-v2/';
const dist = resolve(preview ? 'dist-preview' : 'dist');
const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
};

const legacyWorker = `
const path = new URL('index.html', self.registration.scope);
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open('worktimer-v2-shell-legacy-test').then(
    (cache) => cache.addAll([new Request(path, { cache: 'reload' })])
  ));
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  if (event.request.mode === 'navigate' && new URL(event.request.url).pathname === new URL(self.registration.scope).pathname) {
    event.respondWith(caches.match(path).then((response) => response ?? fetch(event.request)));
  }
});
`;

const test = baseTest.extend<{ host: { url: string; release: 'old' | 'first' | 'second' } }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires fixture destructuring.
  host: async ({}, provide) => {
    const host = { url: '', release: 'first' } as {
      url: string;
      release: 'old' | 'first' | 'second';
    };
    const worker = await readFile(resolve(dist, 'offline.js'), 'utf8');
    const updatedWorker = worker.replace(/("release":")[^"]+/, '$1updated-in-test');
    expect(updatedWorker).not.toBe(worker);
    const html = await readFile(resolve(dist, 'index.html'), 'utf8');

    const server = createServer(async (request, response) => {
      const path = new URL(request.url ?? '/', 'http://localhost').pathname;
      if (path === `${scope}index.html`) {
        response.writeHead(308, { Location: scope }).end();
        return;
      }

      if (path === `${scope}recover.html`) {
        response.writeHead(308, { Location: `${scope}recover` }).end();
        return;
      }
      const relative = path === `${scope}recover` ? 'recover.html' : path.slice(scope.length);
      const file = resolve(dist, relative);
      if (path === scope) {
        response
          .writeHead(200, { 'Content-Type': contentTypes['.html'] })
          .end(
            html.replace('<head>', `<head><meta name="test-release" content="${host.release}">`),
          );
      } else if (path === `${scope}offline.js`) {
        response
          .writeHead(200, { 'Content-Type': contentTypes['.js'], 'Cache-Control': 'no-cache' })
          .end(
            host.release === 'old'
              ? legacyWorker
              : host.release === 'first'
                ? worker
                : updatedWorker,
          );
      } else if (path.startsWith(scope) && file.startsWith(dist + sep)) {
        try {
          const contents = await readFile(file);
          response
            .writeHead(200, {
              'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream',
            })
            .end(contents);
        } catch {
          response.writeHead(404).end();
        }
      } else {
        response.writeHead(404).end();
      }
    });
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No test server port');
    host.url = `http://127.0.0.1:${address.port}${scope}`;
    try {
      await provide(host);
    } finally {
      await new Promise<void>((closed) => server.close(() => closed()));
    }
  },
});

function openProfile(info: TestInfo) {
  return chromium.launchPersistentContext(info.outputPath('profile'), {
    executablePath: process.env.WORKTIMER_CHROMIUM,
    locale: 'en-GB',
    viewport: { width: 390, height: 844 },
  });
}

async function waitForWorker(page: Page) {
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
}

async function saveShiftAndSettings(page: Page) {
  await page.getByRole('button', { name: 'Add work day' }).click();
  const editor = page.getByRole('dialog', { name: 'Add work day' });
  await editor.getByLabel('Start time', { exact: true }).fill('0800');
  await editor.getByLabel('End time', { exact: true }).fill('1700');
  await editor.getByRole('textbox', { name: 'Note' }).fill('Persistent shift');
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Work day saved.' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Appearance').selectOption('dark');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
}

async function expectLocalData(page: Page) {
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await expect(page.getByText('Persistent shift', { exact: true })).toBeVisible();
}

test('app shell survives browser restart, offline launch, reconnect and update', async ({
  host,
}, info) => {
  test.setTimeout(60000);
  let context = await openProfile(info);
  try {
    let page = context.pages()[0];
    await page.goto(host.url);
    await waitForWorker(page);
    await saveShiftAndSettings(page);
    await context.close();

    context = await openProfile(info);
    page = context.pages()[0];
    await page.goto(host.url);
    await expectLocalData(page);
    await context.close();

    context = await openProfile(info);
    page = context.pages()[0];
    await context.setOffline(true);
    await page.goto(host.url);
    await expect(page.locator('meta[name="test-release"]')).toHaveAttribute('content', 'first');
    await expectLocalData(page);

    await context.setOffline(false);
    host.release = 'second';
    await page.reload();
    await expect(page.locator('meta[name="test-release"]')).toHaveAttribute('content', 'second');
    await page.evaluate(async () =>
      (await navigator.serviceWorker.ready).update().then(() => undefined),
    );
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const registration = await navigator.serviceWorker.getRegistration();
          return registration?.waiting?.state;
        }),
      )
      .toBe('installed');
    await context.close();

    context = await openProfile(info);
    page = context.pages()[0];
    await page.goto(host.url);
    await waitForWorker(page);
    await expect
      .poll(() =>
        page.evaluate(async () =>
          (await caches.keys()).filter((key) => key.startsWith('worktimer-v2-offline-shell:')),
        ),
      )
      .toEqual([`worktimer-v2-offline-shell:${scope}:updated-in-test`]);
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('meta[name="test-release"]')).toHaveAttribute('content', 'second');
    await expectLocalData(page);
  } finally {
    await context.close();
  }
});

test('recovers a redirected cached navigation while preserving IndexedDB', async ({
  host,
}, info) => {
  test.setTimeout(60000);
  host.release = 'old';
  let context = await openProfile(info);
  try {
    let page = context.pages()[0];
    await page.goto(host.url);
    await waitForWorker(page);
    await saveShiftAndSettings(page);
    expect(
      await page.evaluate(async () => {
        const index = new URL('index.html', location.href);
        return (await caches.match(index))?.redirected;
      }),
    ).toBe(true);
    await context.close();

    context = await openProfile(info);
    page = context.pages()[0];
    await expect(page.goto(host.url)).rejects.toThrow('net::ERR_FAILED');
    host.release = 'first';
    page = await context.newPage();
    await page.goto(new URL('recover.html', host.url).href);
    await expect(page.getByRole('status')).toHaveText('WorkTimer is ready.');
    await page.getByRole('link', { name: 'Open WorkTimer' }).click();
    await expectLocalData(page);
    await context.close();

    context = await openProfile(info);
    await context.setOffline(true);
    page = context.pages()[0];
    await page.goto(host.url);
    await expectLocalData(page);
  } finally {
    await context.close();
  }
});
