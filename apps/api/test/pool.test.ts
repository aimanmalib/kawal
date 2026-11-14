import { describe, expect, it } from 'vitest';
import {
  AnvilPool,
  JobTimeoutError,
  PoolBusyError,
  PoolUnavailableError,
  UpstreamUnavailableError,
  type PoolOptions,
} from '../src/engine/pool.js';
import { fakeRpc, fakeSpawn, recorded, type FakeRpcLog } from './helpers.js';

const forkUrls = ['https://rpc-a.example', 'https://rpc-b.example'];

function makePool(over: Partial<PoolOptions> = {}, override?: Parameters<typeof fakeRpc>[0]) {
  const sp = fakeSpawn();
  const r = fakeRpc(override);
  const pool = new AnvilPool({
    size: 2,
    host: '127.0.0.1',
    basePort: 18545,
    hardfork: 'shanghai',
    chainId: 1990,
    forkUrls,
    startupTimeoutMs: 1000,
    rpcTimeoutMs: 1000,
    jobTimeoutMs: 1000,
    maxQueue: 1,
    maxRestarts: 2,
    spawn: sp.spawn,
    rpc: r.rpc,
    sleep: async () => undefined,
    ...over,
  });
  return { pool, ...sp, ...r };
}

const recordedHead = BigInt(recorded.eth_blockNumber!.result as string);
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('AnvilPool', () => {
  it('starts one loopback anvil per slot with the Shanghai hardfork and no CREATE2 deployer', async () => {
    const { pool, children } = makePool();
    await pool.start();
    expect(children).toHaveLength(2);
    const args = children[0]!.args;
    const flag = (name: string) => args[args.indexOf(name) + 1];
    expect(flag('--hardfork')).toBe('shanghai');
    expect(flag('--host')).toBe('127.0.0.1');
    expect(flag('--port')).toBe('18545');
    expect(flag('--chain-id')).toBe('1990');
    expect(flag('--fork-url')).toBe(forkUrls[0]);
    expect(args).toContain('--no-rate-limit');
    expect(args).toContain('--disable-default-create2-deployer');
    expect(children[1]!.args).toContain('18546');
    expect(pool.stats()).toMatchObject({ size: 2, ready: 2, busy: 0, queued: 0 });
    await pool.stop();
  });

  it('resets the fork to latest before each job and reports the block', async () => {
    const { pool, calls } = makePool();
    await pool.start();
    const lease = await pool.run(async (l) => l);
    expect(lease.block).toBe(recordedHead);
    expect(lease.url).toMatch(/^http:\/\/127\.0\.0\.1:1854[56]$/);
    const reset = calls.find((c) => c.method === 'anvil_reset')!;
    expect(reset.params).toEqual([{ forking: { jsonRpcUrl: forkUrls[0] } }]);
    await pool.stop();
  });

  it('pins the reset to a requested block', async () => {
    const { pool, calls } = makePool();
    await pool.start();
    await pool.run(async () => undefined, 11906665n);
    const reset = calls.find((c) => c.method === 'anvil_reset')!;
    expect(reset.params).toEqual([{ forking: { jsonRpcUrl: forkUrls[0], blockNumber: 11906665 } }]);
    await pool.stop();
  });

  it('moves to the next upstream RPC when a reset fails, and remembers it', async () => {
    const failA = (c: FakeRpcLog) =>
      c.method === 'anvil_reset' && JSON.stringify(c.params).includes('rpc-a') ? recorded.anvil_reset_unreachable : undefined;
    const { pool, calls } = makePool({}, failA);
    await pool.start();
    expect((await pool.run(async (l) => l)).forkUrl).toBe(forkUrls[1]);
    await pool.run(async () => undefined);
    const resets = calls.filter((c) => c.method === 'anvil_reset').map((c) => JSON.stringify(c.params));
    expect(resets).toHaveLength(3); // a (fail), b, then b directly
    expect(resets[2]).toContain('rpc-b');
    await pool.stop();
  });

  it('signals limited mode when every upstream RPC fails', async () => {
    const { pool } = makePool({}, (c) => (c.method === 'anvil_reset' ? recorded.anvil_reset_unreachable : undefined));
    await pool.start();
    await expect(pool.run(async () => 1)).rejects.toBeInstanceOf(UpstreamUnavailableError);
    expect(pool.stats().busy).toBe(0);
    await pool.stop();
  });

  it('queues jobs beyond the pool size and refuses past the queue limit', async () => {
    const { pool } = makePool({ size: 1, maxQueue: 1 });
    await pool.start();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const first = pool.run(() => gate);
    await flush();
    const second = pool.run(async () => 'second');
    await flush();
    expect(pool.stats()).toMatchObject({ busy: 1, queued: 1 });
    await expect(pool.run(async () => 'third')).rejects.toBeInstanceOf(PoolBusyError);
    release();
    await first;
    await expect(second).resolves.toBe('second');
    expect(pool.stats()).toMatchObject({ busy: 0, queued: 0 });
    await pool.stop();
  });

  it('times out a slow job and replaces its fork', async () => {
    const { pool, children } = makePool({ size: 1, jobTimeoutMs: 20 });
    await pool.start();
    await expect(pool.run(() => new Promise(() => undefined))).rejects.toBeInstanceOf(JobTimeoutError);
    expect(children[0]!.killed).toBe(true);
    await flush();
    expect(children).toHaveLength(2);
    await expect(pool.run(async () => 'after')).resolves.toBe('after');
    await pool.stop();
  });

  it('restarts a crashed fork up to maxRestarts, then reports unavailable', async () => {
    const { pool, children } = makePool({ size: 1, maxRestarts: 1 });
    await pool.start();
    children[0]!.crash();
    await flush();
    expect(children).toHaveLength(2);
    expect(pool.stats().ready).toBe(1);
    children[1]!.crash();
    await flush();
    expect(children).toHaveLength(2);
    await expect(pool.run(async () => 1)).rejects.toBeInstanceOf(PoolUnavailableError);
    await pool.stop();
  });

  it('fails start when anvil never answers', async () => {
    const { pool, children } = makePool({ size: 1, startupTimeoutMs: 5 }, (c) =>
      c.method === 'web3_clientVersion' ? { error: { code: -1, message: 'connection refused' } } : undefined,
    );
    await expect(pool.start()).rejects.toBeInstanceOf(PoolUnavailableError);
    expect(children[0]!.killed).toBe(true);
    await pool.stop();
  });

  it('reports a missing anvil binary as unavailable instead of crashing the process', async () => {
    // Real spawn: a missing binary emits 'error' on the child, which would be an uncaught exception.
    const { pool } = makePool({ size: 1, startupTimeoutMs: 50, spawn: undefined, anvilBin: '/nonexistent/anvil' }, () => ({
      error: { code: -1, message: 'connection refused' },
    }));
    await expect(pool.start()).rejects.toBeInstanceOf(PoolUnavailableError);
    await new Promise((r) => setTimeout(r, 20));
    await pool.stop();
  });

  it('rejects waiting jobs and new jobs once stopped', async () => {
    const { pool } = makePool({ size: 1, maxQueue: 2 });
    await pool.start();
    const hold = pool.run(() => new Promise(() => undefined));
    hold.catch(() => undefined);
    await flush();
    const waiting = pool.run(async () => 1);
    await pool.stop();
    await expect(waiting).rejects.toBeInstanceOf(PoolUnavailableError);
    await expect(pool.run(async () => 1)).rejects.toBeInstanceOf(PoolUnavailableError);
  });
});
