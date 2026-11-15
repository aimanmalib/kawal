// Live: approvals of a real QIE mainnet owner from the explorer and the public RPC, a `.qie` name lookup,
// and the first listed revoke previewed on an anvil fork through POST /v1/simulate (the page's flow).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { resolveName } from '../../src/approvals/names.js';
import { chainReader } from '../../src/approvals/reader.js';
import { ApprovalService } from '../../src/approvals/service.js';
import { loadConfig } from '../../src/config.js';
import { Chain } from '../../src/engine/chain.js';
import { ExplorerAbis, httpFetcher } from '../../src/engine/explorer.js';
import { AnvilPool } from '../../src/engine/pool.js';
import { httpRpc } from '../../src/engine/rpc.js';
import { PreviewService } from '../../src/engine/service.js';
import { engineOptions } from '../simulate-setup.js';

// An address with a long ERC-20 approval history on QIEDEX (found through the explorer's getLogs).
const OWNER = '0x2d0aecc715e105bc223110387f73c35b04d3d2e6';
const config = loadConfig();
const { pool: p, simulate } = config.limits;
const upstream = new Chain(config.mainnet.rpc[0]!, httpRpc, p.rpcTimeoutMs);
const contracts = new ExplorerAbis({ apiV2: config.mainnet.explorer.apiV2, cacheHours: 24, timeoutMs: 5000, dbFile: ':memory:' });
const pool = new AnvilPool({
  size: 1,
  host: p.host,
  basePort: p.basePort + 210,
  hardfork: p.hardfork,
  chainId: config.mainnet.chainId,
  forkUrls: config.mainnet.rpc,
  startupTimeoutMs: p.startupTimeoutMs,
  rpcTimeoutMs: p.rpcTimeoutMs,
  jobTimeoutMs: simulate.timeoutMs,
  maxQueue: simulate.maxQueue,
  maxRestarts: 0,
  anvilBin: process.env.KAWAL_ANVIL_BIN,
});
const app = buildApp({
  config,
  service: new PreviewService({ pool, mainnet: config.mainnet, rpc: httpRpc, rpcTimeoutMs: p.rpcTimeoutMs, cacheMs: 0, maxCacheEntries: 1, engine: engineOptions(config, httpRpc, contracts) }),
  approvals: {
    service: new ApprovalService({
      rules: config.rules,
      limits: config.limits.approvals,
      reader: chainReader(upstream, config.mainnet.kawal.lens, config.limits.approvals.readConcurrency),
      logs: { api: config.mainnet.explorer.api, fetcher: httpFetcher, timeoutMs: 10_000 },
      contracts,
    }),
    resolve: (label) => resolveName(upstream, config.mainnet.names.registry, label, config.mainnet.names.tld),
  },
});

beforeAll(() => pool.start());
afterAll(() => pool.stop());

describe('approvals on QIE mainnet', () => {
  it('lists open approvals and previews revoking the first one on a fork', async () => {
    const res = await app.inject({ method: 'GET', url: `/v1/approvals/${OWNER}` });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.items.length + body.cleared).toBeGreaterThan(0);
    const item = body.items[0];
    if (!item) return;
    const preview = await app.inject({ method: 'POST', url: '/v1/simulate', payload: { from: OWNER, to: item.revoke.to, data: item.revoke.data, assumeFunded: true } });
    expect(preview.statusCode, preview.body).toBe(200);
    const pv = preview.json();
    expect(pv.success).toBe(true);
    expect(pv.approvals[0]).toMatchObject({ token: item.token, spender: item.spender, approved: false });
  }, 120_000);

  it('resolves a registered .qie name and refuses an unregistered one', async () => {
    const owner = await resolveName(upstream, config.mainnet.names.registry, 'qkulk75527', config.mainnet.names.tld);
    expect(owner).toMatch(/^0x[0-9a-f]{40}$/);
    const res = await app.inject({ method: 'GET', url: '/v1/approvals/qkulk75527.qie' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ owner, name: 'qkulk75527.qie' });
    const missing = await app.inject({ method: 'GET', url: '/v1/approvals/zz-not-registered-9.qie' });
    expect(missing.statusCode).toBe(404);
  }, 60_000);
});
