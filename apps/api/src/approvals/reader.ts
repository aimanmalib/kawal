// Current state for the pairs found in the logs, read at one block. With KawalLens on mainnet the allowances
// come back in one call (`KawalLens.allowances`); until then each pair is one `allowance` eth_call.
import { parseAbi, type Hex } from 'viem';
import { erc20Abi } from '../engine/abi.js';
import { Chain } from '../engine/chain.js';
import { mapLimited } from '../engine/map-limited.js';

export interface Pair {
  token: string;
  spender: string;
}

export interface ApprovalReader {
  head(): Promise<{ block: number; time: number }>;
  /** Allowance per pair; null when the token did not answer. */
  allowances(owner: string, pairs: Pair[], block: number): Promise<(bigint | null)[]>;
  /** isApprovedForAll per pair; null when the collection did not answer. */
  operators(owner: string, pairs: Pair[], block: number): Promise<(boolean | null)[]>;
  /** Whether each address has code; null when the RPC did not answer. */
  hasCode(addresses: string[], block: number): Promise<(boolean | null)[]>;
  tokens(addresses: string[], block: number): Promise<{ symbol: string | null; decimals: number | null }[]>;
}

export const lensAllowancesAbi = parseAbi([
  'struct AllowanceInfo { bool ok; uint256 amount; }',
  'function allowances(address owner, address[] tokenList, address[] spenders) view returns (AllowanceInfo[] out)',
]);
const operatorAbi = parseAbi(['function isApprovedForAll(address owner, address operator) view returns (bool)']);

const tag = (block: number) => ('0x' + block.toString(16)) as Hex;

export function chainReader(chain: Chain, lens: string | null, concurrency: number): ApprovalReader {
  return {
    async head() {
      const b = await chain.call<{ number: string; timestamp: string }>('eth_getBlockByNumber', ['latest', false]);
      return { block: parseInt(b.number, 16), time: parseInt(b.timestamp, 16) };
    },
    async allowances(owner, pairs, block) {
      if (lens && pairs.length) {
        const out = await chain.read<readonly { ok: boolean; amount: bigint }[]>(
          lens,
          lensAllowancesAbi,
          'allowances',
          [owner, pairs.map((p) => p.token), pairs.map((p) => p.spender)],
          tag(block),
        );
        if (out && out.length === pairs.length) return out.map((r) => (r.ok ? r.amount : null));
      }
      return mapLimited(pairs, concurrency, (p) => chain.read<bigint>(p.token, erc20Abi, 'allowance', [owner, p.spender], tag(block)));
    },
    operators(owner, pairs, block) {
      return mapLimited(pairs, concurrency, (p) => chain.read<boolean>(p.token, operatorAbi, 'isApprovedForAll', [owner, p.spender], tag(block)));
    },
    hasCode(addresses, block) {
      return mapLimited(addresses, concurrency, async (a) => {
        const code = await chain.code(a, tag(block)).catch(() => null);
        return typeof code === 'string' ? code.length > 2 : null;
      });
    },
    tokens(addresses, block) {
      return mapLimited(addresses, concurrency, async (a) => {
        const [symbol, decimals] = await Promise.all([
          chain.read<string>(a, erc20Abi, 'symbol', [], tag(block)),
          chain.read<number>(a, erc20Abi, 'decimals', [], tag(block)),
        ]);
        return { symbol: typeof symbol === 'string' ? symbol.slice(0, 32) : null, decimals: typeof decimals === 'number' ? decimals : null };
      });
    },
  };
}
