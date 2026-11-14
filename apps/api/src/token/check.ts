// One token check on a fork reset to block N: route, round trip, static facts, verdict.
import { toHex } from 'viem';
import type { Limits, Mainnet, Rules } from '../config.js';
import { Chain } from '../engine/chain.js';
import type { ForkLease } from '../engine/pool.js';
import type { RpcCall } from '../engine/rpc.js';
import { findRoute } from './market.js';
import { judge, type TokenReport } from './report.js';
import { roundTrip } from './roundtrip.js';
import { staticFacts, type TokenSource } from './static.js';

export interface CheckOptions {
  mainnet: Mainnet;
  rules: Rules;
  tokenCheck: Limits['tokenCheck'];
  rpc: RpcCall;
  rpcTimeoutMs: number;
  receiptWaitMs: number;
  receiptPollMs: number;
  sleep?: (ms: number) => Promise<void>;
  source?: TokenSource;
}

export async function checkToken(lease: ForkLease, token: string, o: CheckOptions): Promise<TokenReport> {
  const chain = new Chain(lease.url, o.rpc, o.rpcTimeoutMs);
  const tag = toHex(lease.block);
  const tc = o.tokenCheck;
  const t = token.toLowerCase();
  const route = await findRoute(chain, o.mainnet, t, { maxBuyWei: BigInt(tc.maxBuyWei), maxReserveBps: tc.maxReserveBps }, tag);
  // Static facts read block N, so they can run before the trip changes the fork.
  const facts = await staticFacts(chain, t, route?.pair ?? null, { rules: o.rules, dead: tc.deadAddresses, topHolders: tc.topHolders, source: o.source }, tag);
  const trip = route
    ? await roundTrip(chain, route, t, {
        router: o.mainnet.qiedex.router,
        probe: tc.probeAddress,
        recipient: tc.probeRecipient,
        fundingWei: BigInt(tc.probeFundingWei),
        gasLimit: tc.gasLimit,
        receiptWaitMs: o.receiptWaitMs,
        receiptPollMs: o.receiptPollMs,
        ...(o.sleep ? { sleep: o.sleep } : {}),
      }, lease.block)
    : null;
  const { verdict, reasons, maxTaxBps } = judge(trip, facts, tc.verdict);
  return {
    token: t,
    chainId: o.mainnet.chainId,
    block: Number(lease.block),
    route: route ? { pair: route.pair, path: route.path, amountInWei: route.amountInWei.toString() } : null,
    trip,
    facts,
    maxTaxBps,
    verdict,
    reasons,
  };
}
