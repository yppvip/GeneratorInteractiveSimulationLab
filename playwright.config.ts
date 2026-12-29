import { defineConfig } from '@playwright/test';

const port = 4174;
const baseURL = `http://127.0.0.1:${port}`;
const releaseDirectory = process.env.GIS_RELEASE_DIR;
const serve = `node scripts/serve-static.mjs --host 127.0.0.1 --port ${port} --root dist`;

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
    cwd: releaseDirectory,
    command: releaseDirectory ? serve : `pnpm run build && ${serve}`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
