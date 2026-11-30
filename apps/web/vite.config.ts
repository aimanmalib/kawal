import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// llms.txt at the repository root is the map of Kawal for AI readers; the build serves the same file at /llms.txt.
const llmsTxt: Plugin = {
  name: 'kawal-llms-txt',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'llms.txt', source: readFileSync(new URL('../../llms.txt', import.meta.url), 'utf8') });
  },
};

// The web app is static. In development, /v1 is proxied to the API (KAWAL_API, default port 8080).
// Message files and mainnet facts are read from ../../config at build time, so text changes need no code edit.
export default defineConfig({
  plugins: [react(), llmsTxt],
  server: {
    fs: { allow: ['../..'] },
    proxy: { '/v1': process.env.KAWAL_API ?? 'http://127.0.0.1:8080' },
  },
  build: { outDir: 'dist', sourcemap: false, assetsInlineLimit: 0 },
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
});
