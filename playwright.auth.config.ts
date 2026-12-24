import { defineConfig } from '@playwright/test';

const baseURL = 'http://localhost:4174/worktimer-v2/';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.auth-e2e.ts',
  outputDir: './test-results-auth',
  use: {
    baseURL,
    browserName: 'chromium',
    locale: 'en-GB',
    timezoneId: 'Europe/London',
    launchOptions: { executablePath: process.env.WORKTIMER_CHROMIUM },
    trace: 'off',
  },
  webServer: {
    command:
      'vite build --outDir dist-auth && vite preview --outDir dist-auth --port 4174 --strictPort',
    env: {
      ...(process.env.WORKTIMER_SYNC_E2E
        ? {
            VITE_WORKTIMER_FIRESTORE_EMULATOR_URL: `http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8180'}`,
          }
        : {}),
      VITE_WORKTIMER_AUTH_EMULATOR_URL: `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'}`,
    },
    url: baseURL,
    reuseExistingServer: false,
  },
});
