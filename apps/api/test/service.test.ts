// Answer cache, limited-mode fallback and the HTTP edge of POST /v1/simulate.
import { encodeErrorResult } from 'viem';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { errorAbi } from '../src/engine/abi.js';
import { PoolUnavailableError, UpstreamUnavailableError } from '../src/engine/pool.js';
import { RpcError, type RpcCall } from '../src/engine/rpc.js';
import { PreviewService, type PoolLike } from '../src/engine/service.js';
import { cases } from './simulate-cases.js';
import { config, fixture, replayService } from './simulate-replay.js';
import { engineOptions } from './simulate-setup.js';

const all = cases(config.mainnet);
const failingPool = (err: Error): PoolLike => ({ run: () => Promise.reject(err) });

function limitedService(rpc: RpcCall, pool: PoolLike = failingPool(new UpstreamUnavailableError('down'))) {
  return new PreviewService({ pool, mainnet: config.mainnet, rpc, rpcTimeoutMs: 100, cacheMs: 1000, maxCacheEntries: 5, engine: engineOptions(config, rpc) });
}

describe('PreviewService', () => {
  it('reuses an answer for the same transaction within the cache window', async () => {
    const { service, calls } = replayService('approveUnlimited');
    const req = { ...all.approveUnlimited, data: all.approveUnlimited.data, value: 0n, to: all.approveUnlimited.to, assumeFunded: true };
    const first = await service.simulate(req);
    const n = calls.length;
    const second = await service.simulate({ ...req, from: req.from.toLowerCase() });
    expect(first.cached).toBe(false);
    expect(second).toMatchObject({ cached: true, block: fixture.block });
    expect(calls.length).toBe(n);
  });

  it('falls back to limited mode on the public RPC: success and gas only', async () => {
    const seen: string[] = [];
    const rpc: RpcCall = async (url, method) => {
      seen.push(`${url} ${method}`);
      if (url === config.mainnet.rpc[0]) throw new RpcError('HTTP 502');
      return { eth_blockNumber: '0x10', eth_call: '0x', eth_estimateGas: '0x5208' }[method];
    };
    const p = await limitedService(rpc, failingPool(new PoolUnavailableError('no fork'))).simulate({
      from: all.swap.from, to: all.swap.to, data: '0x', value: 1n, assumeFunded: false,
    });
    expect(p).toMatchObject({ mode: 'limited', block: 16, success: true, gasUsed: '21000', tokens: [], calls: [], cached: false });
    expect(seen[0]).toContain(config.mainnet.rpc[0]);
    expect(seen.at(-1)).toBe(`${config.mainnet.rpc[1]} eth_estimateGas`);
  });

  it('limited mode decodes the revert reason from the RPC error data', async () => {
    const data = encodeErrorResult({ abi: errorAbi, errorName: 'Error', args: ['UniswapV2Router: EXPIRED'] });
    const rpc: RpcCall = async (_u, method) => {
      if (method === 'eth_call') throw new RpcError('execution reverted', 3, data);
      return '0x20';
    };
    const p = await limitedService(rpc).simulate({ from: all.swap.from, to: all.swap.to, data: all.swap.data, value: 0n, assumeFunded: false });
    expect(p).toMatchObject({ mode: 'limited', success: false, revertReason: 'UniswapV2Router: EXPIRED' });
  });
});

describe('POST /v1/simulate edge', () => {
  const app = (service = replayService('swap').service) => buildApp({ config, service });

  it('rejects malformed bodies with a translated 400', async () => {
    const big = `0x${'00'.repeat(config.limits.simulate.maxDataBytes + 1)}`;
    for (const payload of [{}, { from: '0x12' }, { from: all.swap.from, data: '0xabc' }, { from: all.swap.from, data: big }, { from: all.swap.from, value: '-1' }]) {
      const res = await app().inject({ method: 'POST', url: '/v1/simulate?lang=ms', payload });
      expect(res.statusCode, JSON.stringify(payload).slice(0, 60)).toBe(400);
      expect(res.json()).toMatchObject({ error: 'invalid_request' });
      expect(res.json().message).toMatch(/^Transaksi tidak sah: /);
    }
  });

  it('limits previews per IP and says when to retry', async () => {
    const a = app();
    const limit = config.limits.rateLimit.simulatePerMinutePerIp;
    for (let i = 0; i < limit; i++) await a.inject({ method: 'POST', url: '/v1/simulate', payload: {} });
    const res = await a.inject({ method: 'POST', url: '/v1/simulate', payload: {} });
    expect(res.statusCode).toBe(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    const other = await a.inject({ method: 'POST', url: '/v1/simulate', payload: {}, remoteAddress: '203.0.113.9' });
    expect(other.statusCode).toBe(400);
  });

  it('answers CORS preflight', async () => {
    const res = await app().inject({ method: 'OPTIONS', url: '/v1/simulate' });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-methods']).toContain('POST');
  });

  it('returns 503 when neither a fork nor any RPC endpoint answers', async () => {
    const rpc: RpcCall = async () => {
      throw new RpcError('HTTP 502');
    };
    const res = await buildApp({ config, service: limitedService(rpc) }).inject({ method: 'POST', url: '/v1/simulate', payload: { from: all.swap.from } });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toBe('upstream_unavailable');
  });
});
