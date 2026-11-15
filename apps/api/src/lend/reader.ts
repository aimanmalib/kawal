// Raw QIELend (Compound v2 style) state for one account at one block (PRD 4.9): `getAssetsIn`,
// `getAccountSnapshot` per configured market, `markets(cToken)` for the collateral factor,
// `oracle().getUnderlyingPrice` and `getAccountLiquidity`. Read only; Kawal never builds QIELend transactions.
import { parseAbi, type Hex } from 'viem';
import type { Mainnet } from '../config.js';
import type { Chain } from '../engine/chain.js';
import { mapLimited } from '../engine/map-limited.js';

export const lendAbi = parseAbi([
  'function getAssetsIn(address account) view returns (address[])',
  'function getAccountLiquidity(address account) view returns (uint256, uint256, uint256)',
  'function markets(address cToken) view returns (bool, uint256, bool)',
  'function oracle() view returns (address)',
  'function getAccountSnapshot(address account) view returns (uint256, uint256, uint256, uint256)',
  'function getUnderlyingPrice(address cToken) view returns (uint256)',
]);

export interface LendMarketRaw {
  id: string;
  market: string;
  /** Config token id of the underlying (`wqie`, `qusdc`…). */
  underlying: string;
  symbol: string;
  decimals: number;
  /** In `getAssetsIn`: counts as collateral. */
  entered: boolean;
  /** Supplied amount in underlying base units (cToken balance × exchange rate). */
  supplied: bigint;
  borrowed: bigint;
  collateralFactor: bigint;
  /** Oracle price scaled 1e(36 − decimals), so `amount × price / 1e18` is USD × 1e18. Null = unreadable. */
  price: bigint | null;
}

export interface LendRaw {
  account: string;
  block: number;
  markets: LendMarketRaw[];
  /** Comptroller's own view (USD × 1e18); null when the call failed or was skipped. */
  liquidity: bigint | null;
  shortfall: bigint | null;
}

const E18 = 10n ** 18n;

/**
 * Reads the account. With `skipIdle`, an account in no market returns no markets (it cannot be borrowing:
 * a borrow enters its market), which keeps the watcher's periodic A3 check to one call per idle address.
 */
export async function readLend(chain: Chain, mainnet: Mainnet, account: string, block: number, concurrency: number, skipIdle = false): Promise<LendRaw> {
  const tag = ('0x' + block.toString(16)) as Hex;
  const { comptroller, markets } = mainnet.lend;
  const assetsIn = await chain.read<readonly string[]>(comptroller, lendAbi, 'getAssetsIn', [account], tag);
  if (assetsIn === null) throw new Error('lend: getAssetsIn unreadable');
  const entered = new Set(assetsIn.map((a) => a.toLowerCase()));
  if (skipIdle && entered.size === 0) return { account, block, markets: [], liquidity: null, shortfall: null };
  const oracle = await chain.read<string>(comptroller, lendAbi, 'oracle', [], tag);
  const rows = await mapLimited(Object.entries(markets), concurrency, async ([id, m]): Promise<LendMarketRaw | null> => {
    const token = mainnet.tokens[m.underlying];
    if (!token) return null;
    const [snap, info, price] = await Promise.all([
      chain.read<readonly bigint[]>(m.market, lendAbi, 'getAccountSnapshot', [account], tag),
      chain.read<readonly [boolean, bigint, boolean]>(comptroller, lendAbi, 'markets', [m.market], tag),
      oracle ? chain.read<bigint>(oracle, lendAbi, 'getUnderlyingPrice', [m.market], tag) : Promise.resolve(null),
    ]);
    // Compound returns a non-zero error code instead of reverting; both mean "unreadable".
    if (!snap || snap[0] !== 0n || !info) throw new Error(`lend: market ${id} unreadable`);
    return {
      id,
      market: m.market.toLowerCase(),
      underlying: m.underlying,
      symbol: token.symbol,
      decimals: token.decimals,
      entered: entered.has(m.market.toLowerCase()),
      supplied: (snap[1]! * snap[3]!) / E18,
      borrowed: snap[2]!,
      collateralFactor: info[1],
      price: price !== null && price > 0n ? price : null,
    };
  });
  const liq = await chain.read<readonly bigint[]>(comptroller, lendAbi, 'getAccountLiquidity', [account], tag);
  const ok = liq !== null && liq[0] === 0n;
  return { account, block, markets: rows.filter((r): r is LendMarketRaw => r !== null), liquidity: ok ? liq[1]! : null, shortfall: ok ? liq[2]! : null };
}
