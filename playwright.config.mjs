import { defineConfig } from '@playwright/test';

// Run through "npm run test:e2e". The web server refuses to start without the emulator.
const port = Number(process.env.E2E_PORT || 5273);
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    locale: 'pl-PL',
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node scripts/local/start.mjs',
    url: `http://127.0.0.1:${port}`,
    env: { LOCAL_WEB_PORT: String(port), LOCAL_API_PORT: String(port - 2172), LOCAL_BUILT: '1' },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
