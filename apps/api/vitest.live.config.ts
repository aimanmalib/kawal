import { defineConfig } from 'vitest/config';

// Live suite: starts real anvil forks of QIE mainnet. Run by hand, never in the gate.
export default defineConfig({
  test: {
    include: ['test/live/**/*.live.test.ts'],
    testTimeout: 120000,
    hookTimeout: 120000,
  },
});
