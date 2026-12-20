// Test doubles for the anvil pool: a fake child process and an RPC answering from recorded anvil replies.
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import type { ChildLike, Spawn } from '../src/engine/pool.js';
import { RpcError, type RpcCall } from '../src/engine/rpc.js';

type Reply = { result?: unknown; error?: { code: number; message: string } };
export const recorded = JSON.parse(
  readFileSync(new URL('./fixtures/anvil-rpc.json', import.meta.url), 'utf8'),
) as Record<string, Reply>;

export class FakeChild extends EventEmitter implements ChildLike {
  static nextPid = 1000;
  readonly pid = FakeChild.nextPid++;
  readonly stderr = new EventEmitter();
  killed = false;
  constructor(readonly args: string[]) {
    super();
  }
  kill(): boolean {
    this.killed = true;
    queueMicrotask(() => this.emit('exit', null, 'SIGTERM'));
    return true;
  }
  crash(): void {
    this.emit('exit', 1, null);
  }
}

export function fakeSpawn() {
  const children: FakeChild[] = [];
  const spawn: Spawn = (_bin, args) => {
    const c = new FakeChild(args);
    children.push(c);
    return c;
  };
  return { spawn, children };
}

export interface FakeRpcLog {
  url: string;
  method: string;
  params: unknown[];
}

/** Answers like anvil did when recorded. `override` may replace a reply for a given call. */
export function fakeRpc(override?: (call: FakeRpcLog) => Reply | undefined) {
  const calls: FakeRpcLog[] = [];
  const rpc: RpcCall = async (url, method, params) => {
    const call = { url, method, params };
    calls.push(call);
    const reply = override?.(call) ?? recorded[method];
    if (!reply) throw new Error(`no recorded reply for ${method}`);
    if (reply.error) throw new RpcError(`${method}: ${reply.error.message}`, reply.error.code);
    return reply.result;
  };
  return { rpc, calls };
}
