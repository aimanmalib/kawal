// Paying for a plan from the browser (decision 0069): the calldata of the token's approve and of KawalPlans'
// subscribe, sending through the connected wallet, waiting for a receipt, and the paid-until time from the receipt's
// Subscribed event. Only the /plans page imports this module, so viem stays out of the first page's bundle.
import { decodeEventLog, encodeFunctionData, parseAbi, type Hex } from 'viem';
import type { Eip1193 } from './wallet';

const plansAbi = parseAbi([
  'function subscribe(uint256 planId, uint256 periods, address account, uint256 maxAmount)',
  'event Subscribed(address indexed account, address indexed payer, uint256 indexed planId, uint256 periods, uint256 amount, uint256 paidUntil)',
]);
const approveAbi = parseAbi(['function approve(address spender, uint256 value) returns (bool)']);

// Addresses are lower-cased before encoding: viem refuses a mixed-case address whose checksum is wrong, and wallets
// differ in how they case the accounts they return. The calldata is the same either way.
const addr = (a: string) => a.toLowerCase() as Hex;

/** `approve(spender, amount)`: exactly the amount, never an unlimited approval. */
export const approveData = (spender: string, amount: bigint): Hex =>
  encodeFunctionData({ abi: approveAbi, functionName: 'approve', args: [addr(spender), amount] });

/** `subscribe(planId, periods, account, maxAmount)`: the contract refuses to take more than `maxAmount`. */
export const subscribeData = (planId: number, periods: bigint, account: string, maxAmount: bigint): Hex =>
  encodeFunctionData({ abi: plansAbi, functionName: 'subscribe', args: [BigInt(planId), periods, addr(account), maxAmount] });

export interface Receipt {
  status: string;
  logs: { address: string; topics: string[]; data: string }[];
}

/** Sends a call with no QIE attached; the wallet estimates the gas. Throws when the wallet refuses. */
export async function sendCall(p: Eip1193, tx: { from: string; to: string; data: string }): Promise<string> {
  return (await p.request({ method: 'eth_sendTransaction', params: [{ ...tx, value: '0x0' }] })) as string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Asks the wallet for the receipt now and then once a block, for up to `blocks` blocks; null when none came. */
export async function waitReceipt(p: Eip1193, hash: string, blocks: number, blockMs: number): Promise<Receipt | null> {
  for (let i = 0; ; i++) {
    const r = (await p.request({ method: 'eth_getTransactionReceipt', params: [hash] }).catch(() => null)) as Receipt | null;
    if (r) return r;
    if (i >= blocks) return null;
    await sleep(blockMs);
  }
}

export const receiptOk = (r: Receipt): boolean => parseInt(r.status, 16) === 1;

/** `paidUntil` (Unix seconds) of the Subscribed event KawalPlans logged for this account and plan; null when none. */
export function paidUntilFromReceipt(r: Receipt, contract: string, account: string, planId: number): number | null {
  for (const log of r.logs) {
    if (log.address.toLowerCase() !== contract.toLowerCase()) continue;
    try {
      const { args } = decodeEventLog({ abi: plansAbi, eventName: 'Subscribed', topics: log.topics as [Hex, ...Hex[]], data: log.data as Hex });
      if (args.account.toLowerCase() === account.toLowerCase() && args.planId === BigInt(planId)) return Number(args.paidUntil);
    } catch {
      // Another event of the same contract.
    }
  }
  return null;
}
