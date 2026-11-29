// The pure parts of scripts/measure-oracle.ts: reads the limits a guarded buy was signed with (from its calldata)
// and what the router measured (from its GuardedSwap event), and turns them into the MEASURED.md lines.
// Hand-decoded on purpose: the layouts are fixed by contracts/src/KawalRouter.sol and the script needs no ABI build.

/** `buy(address[],(uint256,uint16,uint16,uint16,uint32),address,uint256)` */
export const BUY_SELECTOR = '0xc71f50c5';
/** keccak256 of `GuardedSwap(address,address,address,address,uint256,uint256,uint16,uint16,uint16,uint16)` */
export const GUARDED_SWAP_TOPIC = '0xffbe2c76494f6d99ecaa2c16f48abf59a6f280b82670872474524e47f8f4383d';
/** `maxOracleDevBps` at or above this turns the oracle check off (`KawalRouter.ORACLE_OFF`). */
export const ORACLE_OFF = 10_000;

export interface BuyGuard {
  minOut: bigint;
  maxTaxBps: number;
  maxOracleDevBps: number;
  probeBps: number;
  maxOracleAge: number;
}

export interface GuardedSwapLog {
  user: string;
  tokenIn: string;
  tokenOut: string;
  amountIn: bigint;
  delivered: bigint;
  buyTaxBps: number;
  sellTaxBps: number;
  oracleDevBps: number;
  probeBps: number;
}

const words = (hex: string): string[] => (hex.replace(/^0x/, '').match(/.{64}/g) ?? []).map((w) => w);
const num = (w: string | undefined): bigint => {
  if (w === undefined) throw new Error('short data');
  return BigInt('0x' + w);
};
const addr = (w: string | undefined): string => {
  if (w === undefined) throw new Error('short data');
  return '0x' + w.slice(24);
};

/** The Guard a `KawalRouter.buy` call was signed with; null when the input is not a `buy` call. */
export function decodeBuyGuard(input: string): BuyGuard | null {
  if (!input.toLowerCase().startsWith(BUY_SELECTOR)) return null;
  // word 0: offset of `path`; words 1-5: the Guard tuple (all static, so inline); then `to`, `deadline`.
  const w = words(input.slice(BUY_SELECTOR.length));
  return {
    minOut: num(w[1]),
    maxTaxBps: Number(num(w[2])),
    maxOracleDevBps: Number(num(w[3])),
    probeBps: Number(num(w[4])),
    maxOracleAge: Number(num(w[5])),
  };
}

/** The router's GuardedSwap event among a receipt's logs; null when the router emitted none. */
export function findGuardedSwap(logs: { address: string; topics: string[]; data: string }[], router: string): GuardedSwapLog | null {
  const log = logs.find((l) => l.address.toLowerCase() === router.toLowerCase() && l.topics[0]?.toLowerCase() === GUARDED_SWAP_TOPIC);
  if (!log) return null;
  const d = words(log.data);
  return {
    user: addr(log.topics[1]?.replace(/^0x/, '')),
    tokenIn: addr(log.topics[2]?.replace(/^0x/, '')),
    tokenOut: addr(log.topics[3]?.replace(/^0x/, '')),
    amountIn: num(d[1]),
    delivered: num(d[2]),
    buyTaxBps: Number(num(d[3])),
    sellTaxBps: Number(num(d[4])),
    oracleDevBps: Number(num(d[5])),
    probeBps: Number(num(d[6])),
  };
}

const pct = (bps: number) => `${(bps / 100).toFixed(2)}%`;

/** Base units as a decimal string with every digit kept (75876, 6 → "0.075876"). */
export function units(v: bigint, decimals: number): string {
  const s = v.toString().padStart(decimals + 1, '0');
  const whole = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole;
}

export interface OracleFacts {
  router: string;
  block: number;
  /** Token symbol → feed address the router reads (`feedOf`), as configured in config/mainnet.json `oracle.tokenFeeds`. */
  feeds: { symbol: string; feedName: string; feed: string; matchesConfig: boolean }[];
  /** Stable token symbol → whether `isStable` is true on chain. */
  stables: { symbol: string; stable: boolean }[];
  tx: { hash: string; block: number; guard: BuyGuard; event: GuardedSwapLog; tokenOutSymbol: string; tokenOutDecimals: number };
}

/** Bullet lines for the measure-oracle section of docs/MEASURED.md. */
export function oracleLines(f: OracleFacts): string[] {
  const { guard, event } = f.tx;
  const ran = guard.maxOracleDevBps < ORACLE_OFF;
  return [
    ...f.feeds.map(
      (x) =>
        `- \`feedOf(${x.symbol})\` on \`KawalRouter\` at block ${f.block}: \`${x.feed}\`, the QIE Oracle price feed for ${x.feedName} (${x.matchesConfig ? 'the address in config/mainnet.json' : 'NOT the address in config/mainnet.json'})`,
    ),
    `- Stable tokens priced at USD 1.00 (\`isStable\` true at block ${f.block}): ${f.stables.filter((s) => s.stable).length} of ${f.stables.length} (${f.stables.map((s) => s.symbol + (s.stable ? '' : ' (false)')).join(', ')})`,
    `- Guarded buy \`${f.tx.hash}\` (block ${f.tx.block}), QIE to ${f.tx.tokenOutSymbol}: signed with an oracle limit of ${guard.maxOracleDevBps} bps (${pct(guard.maxOracleDevBps)}) and a feed age limit of ${guard.maxOracleAge} s; oracle check ${ran ? 'on' : 'off'}`,
    `- The router measured a shortfall of ${event.oracleDevBps} bps (${pct(event.oracleDevBps)}) against the oracle fair value in that buy (its \`GuardedSwap\` event, \`oracleDevBps\`), inside the limit, so it delivered ${units(event.delivered, f.tx.tokenOutDecimals)} ${f.tx.tokenOutSymbol}`,
  ];
}
