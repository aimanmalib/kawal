// Limited mode (PRD 4.4): when no fork can be reset, ask the public RPC directly with eth_call and
// eth_estimateGas. The answer says only whether the transaction would succeed, why not, and the gas.
import { toHex } from 'viem';
import type { Mainnet } from '../config.js';
import { Chain } from './chain.js';
import { decodeRevert } from './decode.js';
import type { Preview, SimulateRequest } from './preview.js';
import { RpcError, type RpcCall } from './rpc.js';
import { emptyPreview } from './simulate.js';

export class LimitedUnavailableError extends Error {
  override name = 'LimitedUnavailableError';
}

export async function simulateLimited(req: SimulateRequest, mainnet: Mainnet, rpc: RpcCall, timeoutMs: number): Promise<Preview> {
  let last: unknown;
  for (const url of mainnet.rpc) {
    const chain = new Chain(url, rpc, timeoutMs);
    try {
      const block = BigInt(await chain.call<string>('eth_blockNumber', []));
      const tag = toHex(block);
      const tx: Record<string, string> = { from: req.from.toLowerCase(), data: req.data, value: toHex(req.value) };
      if (req.to) tx.to = req.to.toLowerCase();
      const base = { ...emptyPreview(mainnet, block, tx.from!, tx.to ?? null, false), mode: 'limited' as const };
      try {
        await chain.call('eth_call', [tx, tag]);
      } catch (err) {
        if (!(err instanceof RpcError) || !isExecutionError(err)) throw err;
        return { ...base, success: false, revertReason: decodeRevert(err.data) ?? stripMethod(err.message) };
      }
      const gas = await chain.call<string>('eth_estimateGas', [tx, tag]).catch(() => null);
      return { ...base, success: true, gasUsed: gas ? BigInt(gas).toString() : null };
    } catch (err) {
      last = err;
    }
  }
  throw new LimitedUnavailableError(`all RPC endpoints failed: ${(last as Error)?.message ?? 'unknown'}`);
}

/** JSON-RPC execution errors (revert, out of gas, insufficient funds) as opposed to transport failures. */
function isExecutionError(err: RpcError): boolean {
  return err.code === 3 || err.code === -32000 || err.code === -32015 || err.data !== undefined;
}

const stripMethod = (m: string) => m.replace(/^eth_call:\s*/, '');
