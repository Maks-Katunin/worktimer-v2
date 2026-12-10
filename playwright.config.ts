import { defineConfig } from '@playwright/test';

const executablePath = process.env.WORKTIMER_CHROMIUM;
const port = Number(process.env.WORKTIMER_E2E_PORT ?? 4173);
const baseURL = `http://localhost:${port}/worktimer-v2/`;

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  use: {
    baseURL,
    browserName: 'chromium',
    locale: 'en-GB',
    timezoneId: 'Europe/London',
    launchOptions: { executablePath },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run preview -- --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
});
