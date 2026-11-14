// USD values for a preview (PRD 4.4): QIE from the QIE Oracle feed (with its age), configured stables at
// 1.00, oracle-mapped tokens from their feed, and other tokens through their pair reserves against WQIE.
// Prices are for display; no rule enforces anything from a pair price alone.
import { zeroAddress, type Hex } from 'viem';
import type { Mainnet } from '../config.js';
import { oracleAbi, v2FactoryAbi, v2PairAbi } from './abi.js';
import type { Chain } from './chain.js';

export interface FeedPrice {
  feed: string;
  price: number;
  updatedAt: number;
  ageSeconds: number;
}
export interface TokenPrice {
  price: number;
  source: 'stable' | 'oracle' | 'pair';
}
export interface UsdView {
  qie: FeedPrice | null;
  tokens: Record<string, TokenPrice>;
}

type RoundData = readonly [bigint, bigint, bigint, bigint, bigint];

export async function readFeed(chain: Chain, mainnet: Mainnet, symbol: string, tag: Hex, nowSeconds: number) {
  const feed = mainnet.oracle.feeds[symbol];
  if (!feed) return null;
  const round = await chain.read<RoundData>(feed, oracleAbi, 'latestRoundData', [], tag);
  if (!round || round[1] <= 0n) return null;
  const price = Number(round[1]) / 10 ** mainnet.oracle.decimals;
  const updatedAt = Number(round[3]);
  return { feed, price, updatedAt, ageSeconds: Math.max(0, nowSeconds - updatedAt) } satisfies FeedPrice;
}

export async function priceTokens(
  chain: Chain,
  mainnet: Mainnet,
  tokens: { address: string; decimals: number | null }[],
  tag: Hex,
  nowSeconds: number,
): Promise<UsdView> {
  const qie = await readFeed(chain, mainnet, 'QIE', tag, nowSeconds);
  const byAddress = new Map(Object.entries(mainnet.tokens).map(([key, t]) => [t.address.toLowerCase(), key]));
  const wqie = mainnet.tokens.wqie?.address.toLowerCase();
  const out: Record<string, TokenPrice> = {};
  await Promise.all(
    tokens.map(async ({ address, decimals }) => {
      const a = address.toLowerCase();
      const key = byAddress.get(a);
      if (key && mainnet.stables.includes(key)) {
        out[a] = { price: 1, source: 'stable' };
        return;
      }
      const feedSymbol = key ? mainnet.oracle.tokenFeeds[key] : undefined;
      if (feedSymbol) {
        const f = feedSymbol === 'QIE' ? qie : await readFeed(chain, mainnet, feedSymbol, tag, nowSeconds);
        if (f) out[a] = { price: f.price, source: 'oracle' };
        return;
      }
      if (!qie || !wqie || decimals === null) return;
      const p = await pairPriceInQie(chain, mainnet, a, wqie, decimals, tag);
      if (p !== null) out[a] = { price: p * qie.price, source: 'pair' };
    }),
  );
  return { qie, tokens: out };
}

async function pairPriceInQie(chain: Chain, mainnet: Mainnet, token: string, wqie: string, decimals: number, tag: Hex) {
  const pair = await chain.read<string>(mainnet.qiedex.factory, v2FactoryAbi, 'getPair', [token, wqie], tag);
  if (!pair || pair === zeroAddress) return null;
  const [token0, reserves] = await Promise.all([
    chain.read<string>(pair, v2PairAbi, 'token0', [], tag),
    chain.read<readonly [bigint, bigint, number]>(pair, v2PairAbi, 'getReserves', [], tag),
  ]);
  if (!token0 || !reserves) return null;
  const tokenIs0 = token0.toLowerCase() === token;
  const rToken = tokenIs0 ? reserves[0] : reserves[1];
  const rQie = tokenIs0 ? reserves[1] : reserves[0];
  if (rToken === 0n || rQie === 0n) return null;
  return Number(rQie) / 1e18 / (Number(rToken) / 10 ** decimals);
}
