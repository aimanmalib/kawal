// Container health check for kawal-watch: healthy while the heartbeat file was touched within the configured age.
// It reads limits.json alone with JSON.parse instead of loadConfig(): the watcher validates the whole config when it
// starts, and loading the schema library and every config file on each check cost about seven times the CPU.
// The folder follows defaultConfigDir() in config.ts, which is not imported here because it loads that library.
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.env.KAWAL_CONFIG_DIR
  ? resolve(process.env.KAWAL_CONFIG_DIR)
  : resolve(dirname(fileURLToPath(import.meta.url)), '../../../config');

const healthy = (() => {
  try {
    const watch = (JSON.parse(readFileSync(join(dir, 'limits.json'), 'utf8')) as { watch?: Record<string, unknown> }).watch;
    const file = watch?.heartbeatFile;
    const maxAge = watch?.heartbeatMaxAgeSeconds;
    if (typeof file !== 'string' || typeof maxAge !== 'number' || !(maxAge > 0)) return false;
    return Date.now() - statSync(file).mtimeMs < maxAge * 1000;
  } catch {
    return false;
  }
})();
process.exit(healthy ? 0 : 1);
