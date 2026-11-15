// Builds kawal-sdk: ESM and CommonJS bundles (viem stays external, it is a peer dependency) plus type
// declarations. `--pack <dir>` also writes the npm tarball kawal-sdk-<version>.tgz into <dir>, which is
// how the site serves the SDK at /sdk/ (PRD K10: no npm account).
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const pkg = fileURLToPath(new URL('..', import.meta.url));
process.chdir(pkg);
rmSync('dist', { recursive: true, force: true });

const entryPoints = { index: 'src/index.ts', registry: 'src/registry/index.ts' };
const common = { entryPoints, bundle: true, external: ['viem'], platform: 'neutral', target: 'es2020', sourcemap: true, logLevel: 'warning' };
await build({ ...common, format: 'esm', outdir: 'dist/esm', outExtension: { '.js': '.js' } });
await build({ ...common, format: 'cjs', outdir: 'dist/cjs', outExtension: { '.js': '.cjs' } });
execFileSync(process.execPath, [fileURLToPath(import.meta.resolve('typescript/bin/tsc')), '-p', 'tsconfig.build.json'], { stdio: 'inherit' });
// The declarations type message keys from the JSON files, so they ship next to them.
for (const lang of ['en', 'ms']) copyFileSync(`src/i18n/${lang}.json`, `dist/types/i18n/${lang}.json`);

const at = process.argv.indexOf('--pack');
if (at !== -1) {
  const dest = resolve(process.argv[at + 1] ?? 'pack');
  mkdirSync(dest, { recursive: true });
  execFileSync('pnpm', ['pack', '--pack-destination', dest], { stdio: 'inherit' });
}
