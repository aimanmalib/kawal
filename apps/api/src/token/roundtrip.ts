// Buy → transfer → sell on a fork (PRD 4.6 step 2). Probe address P is funded with anvil_setBalance and
// impersonated; nothing here touches the real chain. Each leg's tax is measured from what actually arrived:
//   buy      = 1 − (P's token balance change) / (router quote for the path)
//   transfer = 1 − (P2's balance change) / (half of P's balance, sent P → P2)
//   sell     = 1 − (Transfer logs P → pool) / (everything P still holds, sold for QIE)
// Taxes are basis points (0–10000). A leg that reverts records its reason and stops the trip.
import { encodeFunctionData, toHex, type Hex } from 'viem';
import { erc20Abi, v2RouterAbi } from '../engine/abi.js';
import type { Chain } from '../engine/chain.js';
import { decodeRevert } from '../engine/decode.js';
import { RpcError } from '../engine/rpc.js';
import { waitForReceipt, type Receipt } from '../engine/simulate.js';
import type { Route } from './market.js';

export interface Leg {
  ok: boolean;
  /** Basis points lost on this leg; null when the leg did not run or nothing was expected. */
  taxBps: number | null;
  expected: string;
  received: string;
  reason: string | null;
}

export interface RoundTrip {
  buy: Leg;
  transfer: Leg | null;
  sell: Leg | null;
  sellable: boolean;
}

export interface TripOptions {
  router: string;
  probe: string;
  recipient: string;
  fundingWei: bigint;
  gasLimit: number;
  sleep?: (ms: number) => Promise<void>;
  receiptWaitMs: number;
  receiptPollMs: number;
}

const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
// Fixed so calldata — and therefore a recorded replay — does not depend on the clock.
const DEADLINE = 2n ** 40n;
const lc = (a: string) => a.toLowerCase();
const topicAddress = (t: string | undefined) => (t ? `0x${t.slice(-40)}`.toLowerCase() : '');

export function taxBps(expected: bigint, received: bigint): number | null {
  if (expected <= 0n) return null;
  if (received >= expected) return 0;
  return Number(((expected - received) * 10_000n) / expected);
}

export async function roundTrip(chain: Chain, route: Route, token: string, o: TripOptions, block: bigint): Promise<RoundTrip> {
  const p = lc(o.probe);
  const p2 = lc(o.recipient);
  const t = lc(token);
  await chain.call('anvil_setBalance', [p, toHex(o.fundingWei)]);
  await chain.call('anvil_impersonateAccount', [p]);
  // Every read names the block it reads (the fork's block N, then each mined transaction's block), so a
  // recorded run replays exactly.
  let head: Hex = toHex(block);
  const balance = async (who: string) => (await chain.read<bigint>(t, erc20Abi, 'balanceOf', [who], head)) ?? 0n;
  const send = async (to: string, data: Hex, value = 0n) => {
    const s = await sendTx(chain, { from: p, to, data, value: toHex(value), gas: toHex(o.gasLimit) }, o);
    if (s.receipt?.blockNumber) head = toHex(BigInt(s.receipt.blockNumber));
    return s;
  };

  // Buy.
  const quote = await chain.read<readonly bigint[]>(o.router, v2RouterAbi, 'getAmountsOut', [route.amountInWei, route.path], head);
  const expectedBuy = quote?.[quote.length - 1] ?? 0n;
  const before = await balance(p);
  const buyData = encodeFunctionData({
    abi: v2RouterAbi,
    functionName: 'swapExactETHForTokensSupportingFeeOnTransferTokens',
    args: [0n, route.path as Hex[], p as Hex, DEADLINE],
  });
  const bought = await send(o.router, buyData, route.amountInWei);
  const got = (await balance(p)) - before;
  const buy = leg(bought, expectedBuy, got);
  if (!buy.ok || got <= 0n) return { buy: { ...buy, ok: false, reason: buy.reason ?? 'nothing received' }, transfer: null, sell: null, sellable: false };

  // Transfer half to P2.
  const half = got / 2n;
  const p2Before = await balance(p2);
  const moved = await send(t, encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [p2 as Hex, half] }));
  const transfer = leg(moved, half, (await balance(p2)) - p2Before);

  // Sell everything P still holds.
  const amount = await balance(p);
  if (amount <= 0n) return { buy, transfer, sell: { ...leg(null, 0n, 0n), ok: false, reason: 'nothing left to sell' }, sellable: false };
  const approved = await send(t, encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [o.router as Hex, amount] }));
  if (!approved.ok) return { buy, transfer, sell: leg(approved, amount, 0n), sellable: false };
  const sellData = encodeFunctionData({
    abi: v2RouterAbi,
    functionName: 'swapExactTokensForETHSupportingFeeOnTransferTokens',
    args: [amount, 0n, [...route.path].reverse() as Hex[], p as Hex, DEADLINE],
  });
  const sold = await send(o.router, sellData);
  const arrived = sold.receipt ? sentTo(sold.receipt, t, p, route.pair) : 0n;
  const sell = leg(sold, amount, arrived);
  return { buy, transfer, sell, sellable: sell.ok };
}

interface Sent {
  ok: boolean;
  reason: string | null;
  receipt: Receipt | null;
}

function leg(s: Sent | null, expected: bigint, received: bigint): Leg {
  const ok = s?.ok ?? false;
  return {
    ok,
    taxBps: ok ? taxBps(expected, received) : null,
    expected: expected.toString(),
    received: received.toString(),
    reason: s ? s.reason : null,
  };
}

/** Sum of `token` Transfer logs from `from` to `to` in the receipt. */
function sentTo(r: Receipt, token: string, from: string, to: string): bigint {
  let sum = 0n;
  for (const l of r.logs) {
    if (lc(l.address) !== token || l.topics[0] !== TRANSFER_TOPIC) continue;
    if (topicAddress(l.topics[1]) === from && topicAddress(l.topics[2]) === to) sum += BigInt(l.data);
  }
  return sum;
}

async function sendTx(chain: Chain, tx: Record<string, string>, o: TripOptions): Promise<Sent> {
  let hash: string;
  try {
    hash = await chain.call<string>('eth_sendTransaction', [tx]);
  } catch (err) {
    if (!(err instanceof RpcError)) throw err;
    return { ok: false, reason: decodeRevert(err.data) ?? err.message.replace(/^eth_sendTransaction:\s*/, ''), receipt: null };
  }
  const receipt = await waitForReceipt(chain, hash, o);
  if (receipt.status === '0x1') return { ok: true, reason: null, receipt };
  return { ok: false, reason: await revertReason(chain, tx, receipt), receipt };
}

/** Replays a failed transaction as eth_call at its block's parent to read the revert data. */
async function revertReason(chain: Chain, tx: Record<string, string>, r: Receipt): Promise<string> {
  try {
    const tag = r.blockNumber ? toHex(BigInt(r.blockNumber) - 1n) : 'latest';
    await chain.call('eth_call', [tx, tag]);
    return 'reverted';
  } catch (err) {
    if (err instanceof RpcError) return decodeRevert(err.data) ?? err.message.replace(/^eth_call:\s*/, '');
    return 'reverted';
  }
}
