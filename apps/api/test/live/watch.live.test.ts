// Live: the watcher against an anvil fork of QIE mainnet. A watched address grants an unlimited WQIE
// approval to an address with no code and sends native QIE; one tick must raise A1 (R01 + R02) and A2.
import { encodeFunctionData, maxUint256 } from 'viem';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { erc20Abi } from '../../src/engine/abi.js';
import { Chain } from '../../src/engine/chain.js';
import { AnvilPool } from '../../src/engine/pool.js';
import { httpRpc } from '../../src/engine/rpc.js';
import { WatchStore } from '../../src/watch/store.js';
import { Watcher } from '../../src/watch/watcher.js';

const OWNER = '0x2d0aecc715e105bc223110387f73c35b04d3d2e6';
const SPENDER = '0x000000000000000000000000000000000000ca5e';
const config = loadConfig();
const { pool: p, simulate } = config.limits;
const pool = new AnvilPool({
  size: 1, host: p.host, basePort: p.basePort + 220, hardfork: p.hardfork, chainId: config.mainnet.chainId,
  forkUrls: config.mainnet.rpc, startupTimeoutMs: p.startupTimeoutMs, rpcTimeoutMs: p.rpcTimeoutMs,
  jobTimeoutMs: 60_000, maxQueue: simulate.maxQueue, maxRestarts: 0, anvilBin: process.env.KAWAL_ANVIL_BIN,
});

beforeAll(() => pool.start());
afterAll(() => pool.stop());

describe('kawal-watch on a fork', () => {
  it('raises A1 with R01/R02 and A2 for a watched address', async () => {
    const result = await pool.run(async (lease) => {
      const chain = new Chain(lease.url, httpRpc, p.rpcTimeoutMs);
      const store = new WatchStore(':memory:');
      const sub = store.create({ address: OWNER, webhook: null, locale: 'en', ip: '127.0.0.1' });
      const start = Number(BigInt(await chain.call<string>('eth_blockNumber', [])));
      store.setState('cursor', String(start));

      await chain.call('anvil_impersonateAccount', [OWNER]);
      await chain.call('anvil_setBalance', [OWNER, '0x56bc75e2d63100000']);
      const data = encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [SPENDER, maxUint256] });
      const approveTx = await chain.call<string>('eth_sendTransaction', [{ from: OWNER, to: config.mainnet.tokens.wqie!.address, data, gas: '0x30000' }]);
      const sendTx = await chain.call<string>('eth_sendTransaction', [{ from: OWNER, to: SPENDER, value: '0xde0b6b3a7640000', gas: '0x5208' }]);

      await chain.call('evm_mine', []); // the pool's forks queue transactions until mined
      const receipt = await chain.call<{ status: string } | null>('eth_getTransactionReceipt', [approveTx]);
      expect(receipt?.status).toBe('0x1');
      const watcher = new Watcher({
        chain, store, mainnet: config.mainnet, rules: config.rules, limits: config.limits.watch, lend: config.limits.lend,
        contracts: { get: async () => null }, post: async () => 200,
      });
      const last = await watcher.tick();
      return { start, last, approveTx, sendTx, feed: store.feed(sub.id, 10) };
    });
    expect(result.last).toBeGreaterThan(result.start);
    const a1 = result.feed.find((a) => a.code === 'A1');
    expect(a1).toMatchObject({ tx: result.approveTx, params: { spender: SPENDER, flags: 'R01,R02', level: 'danger' } });
    const a2 = result.feed.find((a) => a.code === 'A2');
    expect(a2).toMatchObject({ tx: result.sendTx, params: { token: null, amount: '1000000000000000000', to: SPENDER } });
  });
});
