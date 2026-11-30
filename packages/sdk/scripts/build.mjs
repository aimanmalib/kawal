// Builds kawal-sdk: ESM and CommonJS bundles (viem stays external, it is a peer dependency), type declarations and
// the `kawal` command (package.json "bin"). `--pack <dir>` also writes the npm tarball kawal-sdk-<version>.tgz into
// <dir>, which is how the site serves the SDK at /sdk/.
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, rmSync } from 'node:fs';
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
// The command is one file for Node 18+ with the few viem helpers it uses bundled in, so `npx <tarball> check 0x…`
// runs from the tarball alone (decision 0070).
await build({
  entryPoints: { kawal: 'src/bin.ts' },
  outdir: 'dist/bin',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node18',
  banner: { js: '#!/usr/bin/env node' },
  logLevel: 'warning',
});
chmodSync('dist/bin/kawal.js', 0o755);
execFileSync(process.execPath, [fileURLToPath(import.meta.resolve('typescript/bin/tsc')), '-p', 'tsconfig.build.json'], { stdio: 'inherit' });
// The declarations type message keys from the JSON files, so they ship next to them.
for (const lang of ['en', 'ms']) copyFileSync(`src/i18n/${lang}.json`, `dist/types/i18n/${lang}.json`);
// The MIT licence asks for its notice in every copy: the repository's LICENSE goes into the package (not tracked here).
copyFileSync('../../LICENSE', 'LICENSE');

const at = process.argv.indexOf('--pack');
if (at !== -1) {
  const dest = resolve(process.argv[at + 1] ?? 'pack');
  mkdirSync(dest, { recursive: true });
  execFileSync('pnpm', ['pack', '--pack-destination', dest], { stdio: 'inherit' });
}
