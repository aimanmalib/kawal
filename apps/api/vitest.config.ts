import { defineConfig } from 'vitest/config';

// Default suite: offline only, recorded fixtures. Live fork tests use vitest.live.config.ts.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['test/live/**'],
    testTimeout: 10000,
  },
});
