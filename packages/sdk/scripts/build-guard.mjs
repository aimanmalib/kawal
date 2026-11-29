// Builds the Kawal Guard browser extension into guard/dist/: the page script (guard/main.ts with the SDK's
// wrapProvider, bundled by esbuild), the manifest, the icons and the English and Malay texts.
// `--zip <dir>` also writes kawal-guard-<version>.zip into <dir>, which is how the site serves it at /guard/.
// The zip is byte-for-byte the same for the same sources: fixed file order and a fixed 1980-01-01 date.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';
import { build } from 'esbuild';

const pkg = fileURLToPath(new URL('..', import.meta.url));
process.chdir(pkg);
const src = 'guard';
const out = join(src, 'dist');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [join(src, 'main.ts')],
  outfile: join(out, 'guard.js'),
  absWorkingDir: pkg,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome111',
  legalComments: 'none',
  logLevel: 'warning',
});
cpSync(join(src, 'manifest.json'), join(out, 'manifest.json'));
cpSync(join(src, 'icons'), join(out, 'icons'), { recursive: true });
cpSync(join(src, '_locales'), join(out, '_locales'), { recursive: true });

function files(dir) {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const p = join(dir, name);
      return statSync(p).isDirectory() ? files(p) : [p];
    });
}

/** A zip archive of `paths` (relative names under `root`), deflated, with a fixed date. */
export function zip(root, paths) {
  const locals = [];
  const central = [];
  let offset = 0;
  const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01
  for (const p of paths) {
    const name = Buffer.from(relative(root, p).split('\\').join('/'));
    const data = readFileSync(p);
    const packed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, packed);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt16LE(0, 12);
    entry.writeUInt16LE(DOS_DATE, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    offset += local.length + name.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(paths.length, 8);
  end.writeUInt16LE(paths.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const at = process.argv.indexOf('--zip');
if (at !== -1) {
  const dest = resolve(process.argv[at + 1] ?? 'pack');
  mkdirSync(dest, { recursive: true });
  const { version } = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8'));
  const file = join(dest, `kawal-guard-${version}.zip`);
  writeFileSync(file, zip(out, files(out)));
  process.stdout.write(`${file}\n`);
}
