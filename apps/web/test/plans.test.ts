// /plans helpers (decision 0069): the route, the approve and subscribe calldata checked word by word against the
// KawalPlans interface, the paid-until time read from a Subscribed log, and the receipt wait.
import { toFunctionSelector } from 'viem';
import { describe, expect, it } from 'vitest';
import { approveData, paidUntilFromReceipt, subscribeData, waitReceipt, type Receipt } from '../src/lib/plans';
import { parseRoute } from '../src/lib/router';
import type { Eip1193 } from '../src/lib/wallet';

const PLANS = '0x0000000000000000000000000000000000c0ffee';
const ACCOUNT = '0x4ddb5933824e9b77ad213eacca9f717eda3b0030';
const word = (v: bigint | string) => (typeof v === 'bigint' ? v.toString(16) : v.slice(2).toLowerCase()).padStart(64, '0');
// keccak256("Subscribed(address,address,uint256,uint256,uint256,uint256)")
const SUBSCRIBED = '0x1913e17d5784005a914657f9e879fcc261644776365f1d84aeb45afcb6da4864';
const subscribedLog = (over: Partial<{ address: string; account: string; plan: bigint; until: bigint }> = {}) => ({
  address: over.address ?? PLANS,
  topics: [SUBSCRIBED, '0x' + word(over.account ?? ACCOUNT), '0x' + word(ACCOUNT), '0x' + word(over.plan ?? 1n)],
  data: '0x' + word(1n) + word(25_000_000n) + word(over.until ?? 1_798_632_000n),
});

describe('plans', () => {
  it('has its own route', () => {
    expect(parseRoute('/plans')).toEqual({ page: 'plans' });
    expect(parseRoute('/plans/')).toEqual({ page: 'plans' });
    expect(parseRoute('/plans/x')).toEqual({ page: 'notFound' });
  });

  it('approves exactly the amount to KawalPlans, then subscribes for one period with that amount as the cap', () => {
    expect(approveData(PLANS, 25_000_000n)).toBe('0x095ea7b3' + word(PLANS) + word(25_000_000n));
    expect(toFunctionSelector('subscribe(uint256,uint256,address,uint256)')).toBe('0x9ad9f658');
    expect(subscribeData(1, 1n, ACCOUNT, 25_000_000n)).toBe('0x9ad9f658' + word(1n) + word(1n) + word(ACCOUNT) + word(25_000_000n));
    // A wallet that returns its account in a case with a wrong checksum still gets the same calldata.
    expect(subscribeData(1, 1n, ACCOUNT.toUpperCase().replace('0X', '0x'), 25_000_000n)).toBe(subscribeData(1, 1n, ACCOUNT, 25_000_000n));
  });

  it("reads paidUntil from the contract's Subscribed event for this account and plan only", () => {
    const r = (logs: Receipt['logs']): Receipt => ({ status: '0x1', logs });
    expect(paidUntilFromReceipt(r([subscribedLog()]), PLANS.toUpperCase().replace('0X', '0x'), ACCOUNT, 1)).toBe(1_798_632_000);
    expect(paidUntilFromReceipt(r([subscribedLog({ address: '0x' + '1'.repeat(40) })]), PLANS, ACCOUNT, 1)).toBeNull();
    expect(paidUntilFromReceipt(r([subscribedLog({ plan: 2n })]), PLANS, ACCOUNT, 1)).toBeNull();
    expect(paidUntilFromReceipt(r([subscribedLog({ account: '0x' + '2'.repeat(40) })]), PLANS, ACCOUNT, 1)).toBeNull();
    // An Approval-shaped log from the same address is skipped, not misread.
    const other = { address: PLANS, topics: ['0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925', '0x' + word(ACCOUNT), '0x' + word(PLANS)], data: '0x' + word(5n) };
    expect(paidUntilFromReceipt(r([other, subscribedLog({ until: 7n })]), PLANS, ACCOUNT, 1)).toBe(7);
  });

  it('waits for the receipt once a block and gives up after the given number of blocks', async () => {
    let asked = 0;
    const never: Eip1193 = { request: async () => (asked++, null) };
    expect(await waitReceipt(never, '0xab', 3, 0)).toBeNull();
    expect(asked).toBe(4);
    let n = 0;
    const later: Eip1193 = { request: async () => (++n < 3 ? null : { status: '0x1', logs: [] }) };
    expect(await waitReceipt(later, '0xab', 10, 0)).toEqual({ status: '0x1', logs: [] });
    expect(n).toBe(3);
  });
});
