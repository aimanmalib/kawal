// Container health check for kawal-watch: healthy while the heartbeat file was touched within the configured age.
import { statSync } from 'node:fs';
import { loadConfig } from './config.js';

const { heartbeatFile, heartbeatMaxAgeSeconds } = loadConfig().limits.watch;
let fresh = false;
try {
  fresh = Date.now() - statSync(heartbeatFile).mtimeMs < heartbeatMaxAgeSeconds * 1000;
} catch {
  fresh = false;
}
process.exit(fresh ? 0 : 1);
