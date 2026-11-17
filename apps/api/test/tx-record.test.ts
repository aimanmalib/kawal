// GET /v1/tx/:hash offline (PRD 3.1 module 12): a hand-built mined swap with ERC-20 Transfer and Approval logs,
// an NFT Transfer that must not count as a token amount, a reverted and a pending transaction, the answer
// cache, the log cap, and the route's 400 / 404 / 429 / 503 answers.
import { describe, expect, it } from 'vitest';
import { encodeAbiParameters, encodeEventTopics, encodeFunctionData, encodeFunctionResult, maxUint256, pad } from 'viem';
import { buildApp } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { erc20Abi, erc721Abi, v2RouterAbi } from '../src/engine/abi.js';
import { Chain } from '../src/engine/chain.js';
import type { RpcCall } from '../src/engine/rpc.js';
import { TxLookupService } from '../src/receipt/service.js';

const config = loadConfig();
const HASH = '0x' + 'ab'.repeat(32);
const PENDING = '0x' + 'cd'.repeat(32);
const FAILED = '0x' + 'ef'.repeat(32);
const SENDER = `0x${'11'.repeat(20)}` as const;
const SPENDER = `0x${'22'.repeat(20)}` as const;
const TOKEN = `0x${'33'.repeat(20)}` as const;
const NFT = `0x${'44'.repeat(20)}` as const;
const ROUTER = config.mainnet.qiedex.router.toLowerCase() as `0x${string}`;

const input = encodeFunctionData({
  abi: v2RouterAbi,
  functionName: 'swapExactETHForTokens',
  args: [1n, [config.mainnet.tokens.wqie!.address as `0x${string}`, TOKEN], SENDER, 2_000_000_000n],
});
const erc20Log = (event: 'Transfer' | 'Approval', a: `0x${string}`, b: `0x${string}`, amount: bigint) => ({
  address: TOKEN,
  topics: encodeEventTopics({ abi: erc20Abi, eventName: event, args: event === 'Transfer' ? { from: a, to: b } : { owner: a, spender: b } }),
  data: encodeAbiParameters([{ type: 'uint256' }], [amount]),
});
const nftLog = {
  address: NFT,
  topics: encodeEventTopics({ abi: erc721Abi, eventName: 'Transfer', args: { from: SENDER, to: SPENDER, tokenId: 7n } }),
  data: '0x',
};
const logs = [erc20Log('Transfer', ROUTER, SENDER, 5_000_000n), erc20Log('Approval', SENDER, SPENDER, maxUint256), nftLog, { address: SENDER, topics: [pad('0x99')], data: '0x' }];

function rpc(calls: string[], down = false): RpcCall {
  return async (_url, method, params) => {
    calls.push(method);
    if (down) throw new Error('down');
    const h = String(params[0]);
    if (method === 'eth_getTransactionByHash') {
      if (![HASH, PENDING, FAILED].includes(h)) return null;
      return { hash: h, from: SENDER, to: ROUTER, nonce: '0x5', value: '0xde0b6b3a7640000', input, blockNumber: h === PENDING ? null : '0x10', gasPrice: '0x3b9aca00' };
    }
    if (method === 'eth_getTransactionReceipt') {
      return { status: h === FAILED ? '0x0' : '0x1', blockNumber: '0x10', gasUsed: '0x5208', effectiveGasPrice: '0x3b9aca00', contractAddress: null, logs: h === FAILED ? [] : logs };
    }
    if (method === 'eth_call') {
      const c = params[0] as { to: string; data: string };
      if (c.to !== TOKEN) return '0x';
      const fn = c.data.startsWith('0x95d89b41') ? 'symbol' : 'decimals';
      return encodeFunctionResult({ abi: erc20Abi, functionName: fn, result: fn === 'symbol' ? 'TKN' : 6 } as never);
    }
    throw new Error(`unexpected ${method}`);
  };
}

const noExplorer = { get: async () => null };
function service(calls: string[], limits: Partial<Config['limits']['txLookup']> = {}, now = () => 0, down = false) {
  return new TxLookupService({
    chain: new Chain('http://rpc.test', rpc(calls, down), 1000),
    mainnet: config.mainnet,
    limits: { ...config.limits.txLookup, ...limits },
    contracts: noExplorer,
    now,
  });
}

describe('TxLookupService', () => {
  it('decodes the call, events, token transfers and approvals of a mined transaction', async () => {
    const r = (await service([]).get(HASH.toUpperCase().replace('0X', '0x')))!;
    expect(r).toMatchObject({ hash: HASH, status: 'success', block: 16, from: SENDER, to: ROUTER, nonce: 5, value: '1000000000000000000', gasUsed: '21000', fee: String(21000n * 10n ** 9n) });
    expect(r.call?.name).toBe('swapExactETHForTokens');
    expect(r.selector).toBe(input.slice(0, 10));
    expect(r.transfers).toEqual([{ token: TOKEN, symbol: 'TKN', decimals: 6, from: ROUTER, to: SENDER, amount: '5000000' }]);
    expect(r.approvals).toEqual([{ token: TOKEN, symbol: 'TKN', decimals: 6, owner: SENDER, spender: SPENDER, amount: maxUint256.toString(), unlimited: true }]);
    expect(r.events.map((e) => e.name)).toEqual(['Transfer', 'Approval', 'Transfer', null]);
    expect(r.events[3]).toMatchObject({ address: SENDER, topics: [pad('0x99')] });
    expect(r.names[ROUTER]).toBeTruthy();
    expect(r.names[TOKEN]).toBe('TKN');
  });

  it('reports reverted and pending transactions; only mined answers are cached', async () => {
    const calls: string[] = [];
    let t = 0;
    const s = service(calls, {}, () => t);
    expect((await s.get(FAILED))!.status).toBe('reverted');
    const pending = (await s.get(PENDING))!;
    expect(pending).toMatchObject({ status: 'pending', block: null, gasUsed: null, fee: null, events: [] });
    calls.length = 0;
    await s.get(FAILED);
    await s.get(PENDING);
    expect(calls).toEqual(['eth_getTransactionByHash']);
    t = config.limits.txLookup.cacheSeconds * 1000;
    calls.length = 0;
    await s.get(FAILED);
    expect(calls).toContain('eth_getTransactionReceipt');
  });

  it('caps the logs it decodes and says how many it left out', async () => {
    const r = (await service([], { maxLogs: 1 }).get(HASH))!;
    expect(r.events).toHaveLength(1);
    expect(r.eventsOmitted).toBe(logs.length - 1);
    expect(r.approvals).toEqual([]);
  });

  it('answers null for a hash the node does not know', async () => {
    expect(await service([]).get('0x' + '00'.repeat(32))).toBeNull();
  });
});

describe('GET /v1/tx/:hash', () => {
  const app = (down = false, limits: Partial<Config['limits']['txLookup']> = {}) => {
    const cfg = { ...config, limits: { ...config.limits, txLookup: { ...config.limits.txLookup, ...limits } } };
    return buildApp({ config: cfg, txLookup: service([], {}, () => 0, down) });
  };

  it('answers the decoded record, 400 for a malformed hash and 404 for an unknown one', async () => {
    const a = app();
    const ok = await a.inject({ url: `/v1/tx/${HASH}` });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['access-control-allow-origin']).toBe('*');
    expect(ok.json()).toMatchObject({ hash: HASH, status: 'success', chainId: config.mainnet.chainId });
    expect((await a.inject({ url: '/v1/tx/0x1234' })).statusCode).toBe(400);
    const missing = await a.inject({ url: `/v1/tx/0x${'00'.repeat(32)}?lang=ms` });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().message).toBe((config.i18n.ms as { errors: Record<string, string> }).errors.txNotFound);
  });

  it('limits lookups per client and answers 503 when the node cannot be read', async () => {
    const a = app(false, { perMinutePerIp: 1 });
    expect((await a.inject({ url: `/v1/tx/${HASH}` })).statusCode).toBe(200);
    const limited = await a.inject({ url: `/v1/tx/${HASH}` });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeTruthy();
    expect((await app(true).inject({ url: `/v1/tx/${HASH}` })).statusCode).toBe(503);
  });
});
