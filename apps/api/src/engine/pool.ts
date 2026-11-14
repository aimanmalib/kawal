// Bounded pool of local anvil forks of QIE mainnet (PRD 4.4). Each job gets one fork, freshly reset to the
// latest block (or a pinned block), and gives it back when done. anvil listens on loopback only; its
// methods are never reachable from outside this process.
import { spawn as nodeSpawn } from 'node:child_process';
import { httpRpc, RpcError, type RpcCall } from './rpc.js';

export interface ChildLike {
  readonly pid?: number;
  kill(signal?: NodeJS.Signals): boolean;
  once(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
}
export type Spawn = (bin: string, args: string[]) => ChildLike;

export interface PoolOptions {
  size: number;
  host: string;
  basePort: number;
  hardfork: string;
  chainId: number;
  forkUrls: string[];
  startupTimeoutMs: number;
  rpcTimeoutMs: number;
  jobTimeoutMs: number;
  maxQueue: number;
  maxRestarts: number;
  anvilBin?: string;
  spawn?: Spawn;
  rpc?: RpcCall;
  sleep?: (ms: number) => Promise<void>;
}

/** What a job sees: the loopback URL of its fork and the block the fork was reset to. */
export interface ForkLease {
  url: string;
  block: bigint;
  forkUrl: string;
}

export class PoolBusyError extends Error {
  override name = 'PoolBusyError';
}
export class JobTimeoutError extends Error {
  override name = 'JobTimeoutError';
}
export class PoolUnavailableError extends Error {
  override name = 'PoolUnavailableError';
}
/** Every upstream RPC failed; callers fall back to limited mode. */
export class UpstreamUnavailableError extends Error {
  override name = 'UpstreamUnavailableError';
}

interface Slot {
  index: number;
  url: string;
  child?: ChildLike;
  ready: boolean;
  busy: boolean;
  restarts: number;
  stopping: boolean;
}

interface Waiter {
  resolve: (slot: Slot) => void;
  reject: (err: Error) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const defaultSpawn: Spawn = (bin, args) => {
  const child = nodeSpawn(bin, args, { stdio: 'ignore' });
  // A missing binary emits 'error' (not always 'exit'); the startup timeout reports it, so do not crash here.
  child.on('error', () => undefined);
  return child;
};

export class AnvilPool {
  private readonly slots: Slot[];
  private readonly queue: Waiter[] = [];
  private readonly rpc: RpcCall;
  private readonly spawn: Spawn;
  private readonly sleep: (ms: number) => Promise<void>;
  private preferred = 0;
  private stopped = false;

  constructor(private readonly opts: PoolOptions) {
    if (opts.forkUrls.length === 0) throw new Error('at least one fork URL is required');
    this.rpc = opts.rpc ?? httpRpc;
    this.spawn = opts.spawn ?? defaultSpawn;
    this.sleep = opts.sleep ?? defaultSleep;
    const hostPart = opts.host.includes(':') ? `[${opts.host}]` : opts.host;
    this.slots = Array.from({ length: opts.size }, (_, index) => ({
      index,
      url: `http://${hostPart}:${opts.basePort + index}`,
      ready: false,
      busy: false,
      restarts: 0,
      stopping: false,
    }));
  }

  /** Arguments for one anvil process. Exposed for tests and for the container health check. */
  argsFor(index: number): string[] {
    const o = this.opts;
    return [
      '--fork-url', o.forkUrls[this.preferred] ?? o.forkUrls[0]!,
      '--hardfork', o.hardfork,
      '--chain-id', String(o.chainId),
      '--no-rate-limit',
      // QIE mainnet has no CREATE2 deployer at the canonical address; previews must not see one.
      '--disable-default-create2-deployer',
      '--host', o.host,
      '--port', String(o.basePort + index),
    ];
  }

  async start(): Promise<void> {
    this.stopped = false;
    await Promise.all(this.slots.map((s) => this.launch(s)));
  }

  async stop(): Promise<void> {
    this.stopped = true;
    for (const w of this.queue.splice(0)) w.reject(new PoolUnavailableError('pool stopped'));
    for (const s of this.slots) this.kill(s);
  }

  stats() {
    return {
      size: this.slots.length,
      ready: this.slots.filter((s) => s.ready).length,
      busy: this.slots.filter((s) => s.busy).length,
      queued: this.queue.length,
    };
  }

  /**
   * Runs `job` on a fork reset to `block` (latest when omitted). Rejects with PoolBusyError when the wait
   * queue is full, JobTimeoutError after jobTimeoutMs (the fork is then restarted), and
   * UpstreamUnavailableError when no upstream RPC can serve the reset.
   */
  async run<T>(job: (lease: ForkLease) => Promise<T>, block?: bigint): Promise<T> {
    if (this.stopped) throw new PoolUnavailableError('pool stopped');
    const slot = await this.acquire();
    let timer: NodeJS.Timeout | undefined;
    let timedOut = false;
    try {
      const work = (async () => job(await this.reset(slot, block)))();
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          reject(new JobTimeoutError(`job exceeded ${this.opts.jobTimeoutMs} ms`));
        }, this.opts.jobTimeoutMs);
      });
      work.catch(() => undefined); // a late failure after a timeout must not surface as unhandled
      return await Promise.race([work, timeout]);
    } finally {
      clearTimeout(timer);
      if (timedOut) {
        // The fork may still be executing; replace it rather than hand it to the next job.
        slot.busy = false;
        this.kill(slot);
        void this.launch(slot).catch(() => undefined);
      } else {
        this.release(slot);
      }
    }
  }

  private acquire(): Promise<Slot> {
    const idle = this.slots.find((s) => s.ready && !s.busy);
    if (idle) {
      idle.busy = true;
      return Promise.resolve(idle);
    }
    if (!this.slots.some((s) => s.ready || s.child)) {
      return Promise.reject(new PoolUnavailableError('no preview fork is running'));
    }
    if (this.queue.length >= this.opts.maxQueue) {
      return Promise.reject(new PoolBusyError(`queue full (${this.opts.maxQueue})`));
    }
    return new Promise((resolve, reject) => this.queue.push({ resolve, reject }));
  }

  private release(slot: Slot): void {
    if (!slot.ready) {
      slot.busy = false;
      return;
    }
    const next = this.queue.shift();
    slot.busy = next !== undefined;
    next?.resolve(slot);
  }

  private async reset(slot: Slot, block?: bigint): Promise<ForkLease> {
    const urls = this.opts.forkUrls;
    let lastError: unknown;
    for (let i = 0; i < urls.length; i++) {
      const idx = (this.preferred + i) % urls.length;
      const forking: { jsonRpcUrl: string; blockNumber?: number } = { jsonRpcUrl: urls[idx]! };
      if (block !== undefined) forking.blockNumber = Number(block);
      try {
        await this.call(slot, 'anvil_reset', [{ forking }]);
        const head = BigInt((await this.call(slot, 'eth_blockNumber', [])) as string);
        this.preferred = idx;
        return { url: slot.url, block: head, forkUrl: urls[idx]! };
      } catch (err) {
        lastError = err;
        // Only upstream failures move on to the next endpoint; a dead local fork is not an upstream problem.
        if (!(err instanceof RpcError)) break;
      }
    }
    throw new UpstreamUnavailableError(`fork reset failed: ${(lastError as Error)?.message ?? 'unknown'}`);
  }

  private call(slot: Slot, method: string, params: unknown[]): Promise<unknown> {
    return this.rpc(slot.url, method, params, this.opts.rpcTimeoutMs);
  }

  private async launch(slot: Slot): Promise<void> {
    if (this.stopped) return;
    slot.ready = false;
    slot.stopping = false;
    const child = this.spawn(this.opts.anvilBin ?? 'anvil', this.argsFor(slot.index));
    slot.child = child;
    child.once('exit', () => this.onExit(slot, child));
    const deadline = Date.now() + this.opts.startupTimeoutMs;
    while (Date.now() < deadline && slot.child === child) {
      try {
        await this.call(slot, 'web3_clientVersion', []);
        slot.ready = true;
        this.release(slot);
        return;
      } catch {
        await this.sleep(200);
      }
    }
    if (slot.child === child) this.kill(slot);
    throw new PoolUnavailableError(`fork ${slot.index} did not start within ${this.opts.startupTimeoutMs} ms`);
  }

  private onExit(slot: Slot, child: ChildLike): void {
    if (slot.child !== child) return;
    slot.child = undefined;
    slot.ready = false;
    if (slot.stopping || this.stopped) return;
    if (slot.restarts >= this.opts.maxRestarts) {
      if (!this.slots.some((s) => s.ready || s.child)) {
        for (const w of this.queue.splice(0)) w.reject(new PoolUnavailableError('all preview forks stopped'));
      }
      return;
    }
    slot.restarts++;
    void this.launch(slot).catch(() => undefined);
  }

  private kill(slot: Slot): void {
    slot.ready = false;
    slot.stopping = true;
    const child = slot.child;
    slot.child = undefined;
    child?.kill('SIGTERM');
  }
}
