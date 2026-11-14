// Process entry: load config, start the anvil pool, serve HTTP. Stops the forks on shutdown.
import { loadConfig } from './config.js';
import { buildApp } from './app.js';
import { AnvilPool } from './engine/pool.js';

const config = loadConfig();
const { pool: p, simulate } = config.limits;
const pool = new AnvilPool({
  size: p.size,
  host: p.host,
  basePort: p.basePort,
  hardfork: p.hardfork,
  chainId: config.mainnet.chainId,
  forkUrls: config.mainnet.rpc,
  startupTimeoutMs: p.startupTimeoutMs,
  rpcTimeoutMs: p.rpcTimeoutMs,
  jobTimeoutMs: simulate.timeoutMs,
  maxQueue: simulate.maxQueue,
  maxRestarts: p.maxRestarts,
  anvilBin: process.env.KAWAL_ANVIL_BIN,
});

const app = buildApp({ config, pool, version: process.env.KAWAL_VERSION ?? 'dev', logger: true });

const shutdown = async () => {
  await app.close();
  await pool.stop();
  process.exit(0);
};
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

pool.start().catch((err: Error) => app.log.error({ err }, 'preview pool failed to start'));
await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: Number(process.env.PORT ?? 8080) });
