// Live: starts real anvil forks of QIE mainnet from config and checks a reset reaches a recent block.
// Needs `anvil` on PATH (or KAWAL_ANVIL_BIN) and network access to the public RPC.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { AnvilPool } from '../../src/engine/pool.js';
import { httpRpc } from '../../src/engine/rpc.js';

const config = loadConfig();
const { pool: p, simulate } = config.limits;
const pool = new AnvilPool({
  size: p.size,
  host: p.host,
  basePort: p.basePort + 100,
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

beforeAll(() => pool.start());
afterAll(() => pool.stop());

describe('anvil pool on QIE mainnet', () => {
  it('serves two parallel jobs on forks of the latest block', async () => {
    const upstreamHead = BigInt((await httpRpc(config.mainnet.rpc[0]!, 'eth_blockNumber', [], 10000)) as string);
    const job = (lease: { url: string; block: bigint }) =>
      Promise.all([httpRpc(lease.url, 'eth_chainId', [], 10000), Promise.resolve(lease.block)]);
    const [a, b] = await Promise.all([pool.run(job), pool.run(job)]);
    for (const [chainId, block] of [a, b]) {
      expect(chainId).toBe('0x7c6');
      expect(block >= upstreamHead - 50n).toBe(true);
    }
    expect(pool.stats()).toMatchObject({ ready: 2, busy: 0 });
  });

  it('has no CREATE2 deployer, matching mainnet', async () => {
    const code = await pool.run((l) => httpRpc(l.url, 'eth_getCode', [config.mainnet.absentCanonical.create2Deployer, 'latest'], 10000));
    expect(code).toBe('0x');
  });
});
