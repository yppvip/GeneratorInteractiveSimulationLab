import { defineConfig } from '@playwright/test';

const port = 4174;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/e2e',
  use: {
    baseURL,
    launchOptions: { chromiumSandbox: true },
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chrome', use: { channel: 'chrome' } },
    { name: 'msedge', use: { channel: 'msedge' } },
  ],
  webServer: {
    command: `pnpm run build && node scripts/serve-static.mjs --host 127.0.0.1 --port ${port} --root dist`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
