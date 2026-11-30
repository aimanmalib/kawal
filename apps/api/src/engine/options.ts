// The preview engine's options from the config, in one place: the server (src/server.ts) and the measuring script
// that replays other wallets' swaps (scripts/measure-accuracy.ts) build the same engine.
import type { Config } from '../config.js';
import type { ContractSource } from '../rules/facts.js';
import type { RpcCall } from './rpc.js';
import type { EngineOptions } from './simulate.js';

export function engineOptions(config: Config, rpc: RpcCall, contracts?: ContractSource): EngineOptions {
  const { pool, simulate, explorer } = config.limits;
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
    contracts,
    rules: config.rules,
  };
}
