// Container health check for kawal-watch: healthy while the heartbeat file was touched within the configured age.
import { statSync } from 'node:fs';
import { loadConfig } from './config.js';

const { heartbeatFile, heartbeatMaxAgeSeconds } = loadConfig().limits.watch;
const age = (() => {
  try {
    return Date.now() - statSync(heartbeatFile).mtimeMs;
  } catch {
    return Infinity;
  }
})();
process.exit(age < heartbeatMaxAgeSeconds * 1000 ? 0 : 1);
