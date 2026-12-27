import { defineConfig } from '@playwright/test';

// Port is overridable (E2E_PORT) because 5173 is a common Vite default that other local
// projects may already occupy — reusing a foreign server would silently test the wrong app.
const port = Number(process.env.E2E_PORT ?? 5173);

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    headless: true,
    trace: 'on-first-retry',
  },
  // Self-contained runs: `npm run test:e2e` boots the Vite/Workers dev server itself.
  // Chromium is the default bundled browser — install once with
  // `npx playwright install chromium` (CI uses --with-deps). `reuseExistingServer: false`
  // fails fast with a clear "port in use" error instead of testing a foreign app.
  webServer: {
    command: `npm run dev -- --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
