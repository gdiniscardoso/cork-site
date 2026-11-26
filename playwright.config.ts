import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  use: {
    baseURL: 'http://localhost:4321',
    channel: 'chrome', // use the locally installed Chrome
    acceptDownloads: true,
  },
  webServer: {
    command: 'npm run dev -- --port 4321',
    url: 'http://localhost:4321/ficha-inscricao',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
