// Browser smoke tests: WebKit on an iPhone 13 profile and desktop Chromium, against the built web app
// served by `vite preview`. The API is answered from e2e/fixtures (see e2e/mock-api.ts).
import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.KAWAL_E2E_PORT ?? 4317);

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['line']],
  timeout: 30_000,
  use: { baseURL: `http://127.0.0.1:${port}`, trace: 'off' },
  projects: [
    { name: 'webkit-iphone13', use: { ...devices['iPhone 13'] } },
    { name: 'chromium-desktop', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: `pnpm --filter @kawal/web exec vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
