// Engine options built from config the same way the server builds them.
import type { Config } from '../src/config.js';
import type { ContractInfo } from '../src/engine/explorer.js';
import type { RpcCall } from '../src/engine/rpc.js';
import type { EngineOptions } from '../src/engine/simulate.js';

export function engineOptions(
  config: Config,
  rpc: RpcCall,
  contracts?: { get(a: string): Promise<ContractInfo | null> },
  nowSeconds?: () => number,
): EngineOptions {
  const { simulate, explorer, pool } = config.limits;
  return {
    mainnet: config.mainnet,
    rpc,
    rpcTimeoutMs: pool.rpcTimeoutMs,
    fallbackGas: BigInt(simulate.fallbackGas),
    assumeFundedWei: BigInt(simulate.assumeFundedWei),
    maxExplorerLookups: explorer.maxLookupsPerPreview,
    maxNativeRows: simulate.maxNativeRows,
    receiptPollMs: simulate.receiptPollMs,
    receiptWaitMs: simulate.receiptWaitMs,
    ...(contracts ? { contracts } : {}),
    ...(nowSeconds ? { nowSeconds } : {}),
  };
}
