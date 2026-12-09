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
    command: 'npm run build:emulator && vite preview --outDir dist-auth --port 4174 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
  },
});
