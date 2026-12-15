import { defineConfig } from '@playwright/test';

const port = 43951;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  use: {
    baseURL,
    browserName: 'chromium',
    serviceWorkers: 'block',
  },
  webServer: {
    command: 'npm start',
    url: `${baseURL}/api/health`,
    env: {
      NODE_ENV: 'production',
      PORT: String(port),
      REGISTRY_SOURCE: 'demo',
    },
  },
});
