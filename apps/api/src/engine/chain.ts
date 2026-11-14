// Thin read/write helper over one JSON-RPC endpoint (a local fork or, in limited mode, the public RPC).
import { decodeFunctionResult, encodeFunctionData, type Abi, type Hex } from 'viem';
import type { RpcCall } from './rpc.js';

export type BlockTag = Hex | 'latest';

export class Chain {
  constructor(
    readonly url: string,
    private readonly rpc: RpcCall,
    private readonly timeoutMs: number,
  ) {}

  call<T = unknown>(method: string, params: unknown[]): Promise<T> {
    return this.rpc(this.url, method, params, this.timeoutMs) as Promise<T>;
  }

  async balance(address: string, tag: BlockTag): Promise<bigint> {
    return BigInt(await this.call<string>('eth_getBalance', [address, tag]));
  }

  async code(address: string, tag: BlockTag): Promise<string> {
    return this.call<string>('eth_getCode', [address, tag]);
  }

  /** eth_call of a view function; null when it reverts or returns nothing decodable. */
  async read<T>(address: string, abi: Abi, functionName: string, args: unknown[], tag: BlockTag): Promise<T | null> {
    try {
      const data = encodeFunctionData({ abi, functionName, args } as Parameters<typeof encodeFunctionData>[0]);
      const out = await this.call<Hex>('eth_call', [{ to: address, data }, tag]);
      if (!out || out === '0x') return null;
      return decodeFunctionResult({ abi, functionName, data: out } as Parameters<typeof decodeFunctionResult>[0]) as T;
    } catch {
      return null;
    }
  }
}
