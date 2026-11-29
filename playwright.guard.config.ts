// Kawal Guard extension test: desktop Chromium with the unpacked extension from packages/sdk/guard/dist (build it
// first with `pnpm --filter kawal-sdk run build:guard`). Extensions only load in Chromium, so there is no WebKit
// project here; the dApp page and the Kawal API are answered by routes, so nothing leaves the machine.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e-guard',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['line']],
  timeout: 45_000,
});
