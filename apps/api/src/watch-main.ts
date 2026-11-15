// Process entry for kawal-watch (PRD 4.8): blocks every `pollMs`, A3–A6 every `marketPollMs`, webhook
// deliveries after each tick. Shares watch.sqlite with the API. A heartbeat file is touched after each
// successful tick so the container health check can tell a stuck loop from a running one.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from './config.js';
import { Chain } from './engine/chain.js';
import { ExplorerAbis } from './engine/explorer.js';
import { httpRpc } from './engine/rpc.js';
import { WatchStore } from './watch/store.js';
import { VerdictLog } from './watch/verdicts.js';
import { Watcher } from './watch/watcher.js';
import { httpsPoster } from './watch/webhook.js';

const config = loadConfig();
const lim = config.limits.watch;
const dataDir = process.env.KAWAL_DATA_DIR;
const store = new WatchStore(dataDir ? join(dataDir, 'watch.sqlite') : ':memory:');
const verdicts = new VerdictLog(dataDir ? join(dataDir, 'watch.sqlite') : ':memory:');
const contracts = new ExplorerAbis({
  apiV2: config.mainnet.explorer.apiV2,
  cacheHours: config.limits.explorer.abiCacheHours,
  timeoutMs: config.limits.explorer.timeoutMs,
  dbFile: dataDir ? join(dataDir, 'watch-abi.sqlite') : ':memory:',
});
const chain = new Chain(config.mainnet.rpc[0]!, httpRpc, config.limits.pool.rpcTimeoutMs);
const watcher = new Watcher({ chain, store, mainnet: config.mainnet, rules: config.rules, limits: lim, lend: config.limits.lend, contracts, post: httpsPoster(), verdicts });

const log = (msg: string, extra: Record<string, unknown> = {}) => process.stdout.write(JSON.stringify({ time: new Date().toISOString(), msg, ...extra }) + '\n');

let busy = false;
const tick = async () => {
  if (busy) return;
  busy = true;
  try {
    const block = await watcher.tick();
    const delivered = await watcher.deliverDue();
    writeFileSync(lim.heartbeatFile, String(block ?? ''));
    if (delivered) log('webhooks delivered', { delivered });
  } catch (err) {
    log('tick failed', { error: (err as Error).message });
  } finally {
    busy = false;
  }
};
const market = () =>
  watcher.market().then(
    (n) => n && log('market alerts', { added: n }),
    (err: Error) => log('market check failed', { error: err.message }),
  );
const prune = () => store.prune(lim.retentionDays);

const timers = [setInterval(tick, lim.pollMs), setInterval(market, lim.marketPollMs), setInterval(prune, 86_400_000)];
const shutdown = () => {
  timers.forEach(clearInterval);
  store.close();
  verdicts.close();
  contracts.close();
  process.exit(0);
};
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

log('kawal-watch started', { pollMs: lim.pollMs, rpc: new URL(chain.url).host });
void tick();
void market();
prune();
