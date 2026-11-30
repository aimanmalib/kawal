// GET /v1/plans/:owner (decision 0069): for each paid plan, `paidUntil`, `active` and `price` read from KawalPlans
// with eth_call at one block, with the account's balance of the token plans are paid in, behind a small
// per-account cache (`plans.cacheSeconds`). A read that fails throws, so the route answers 503 rather than a guess.
import { parseAbi, type Hex } from 'viem';
import type { Config } from '../config.js';
import { erc20Abi } from '../engine/abi.js';
import type { Chain } from '../engine/chain.js';

/** The KawalPlans interface Kawal uses (decision 0069). */
export const plansAbi = parseAbi([
  'function subscribe(uint256 planId, uint256 periods, address account, uint256 maxAmount)',
  'function paidUntil(address account, uint256 planId) view returns (uint256)',
  'function price(uint256 planId) view returns (uint256)',
  'function active(address account, uint256 planId) view returns (bool)',
  'event Subscribed(address indexed account, address indexed payer, uint256 indexed planId, uint256 periods, uint256 amount, uint256 paidUntil)',
]);

export interface AccountPlan {
  planId: number;
  id: string;
  /** Unix seconds the plan is paid until; 0 = never paid. */
  paidUntil: number;
  active: boolean;
  /** What KawalPlans charges for one period, in base units (decimal string). */
  price: string;
}

export interface AccountPlans {
  contract: string;
  account: string;
  block: number;
  /** The highest active plan's id, else the first (free) plan's. */
  current: string;
  /** The account's balance of the token plans are paid in, in base units. */
  balance: string;
  plans: AccountPlan[];
  checkedAt: number;
}

export interface PlansServiceOptions {
  chain: Chain;
  config: Config;
  now?: () => number;
}

export class PlansService {
  private readonly cache = new Map<string, AccountPlans>();
  private readonly now: () => number;

  constructor(private readonly o: PlansServiceOptions) {
    this.now = o.now ?? Date.now;
  }

  async get(owner: string): Promise<AccountPlans> {
    const { chain, config } = this.o;
    const contract = config.mainnet.kawal.plans;
    if (!contract) throw new Error('plans: KawalPlans is not deployed');
    const account = owner.toLowerCase();
    const lim = config.limits.plans;
    const hit = this.cache.get(account);
    if (hit && this.now() - hit.checkedAt < lim.cacheSeconds * 1000) return hit;

    const block = Number(BigInt(await chain.call<string>('eth_blockNumber', [])));
    const tag = ('0x' + block.toString(16)) as Hex;
    const token = config.mainnet.tokens[config.pricing.token]!;
    const balance = chain.read<bigint>(token.address, erc20Abi, 'balanceOf', [account], tag);
    const plans: AccountPlan[] = [];
    for (const [planId, p] of config.pricing.plans.entries()) {
      if (p.price === 0) continue;
      const id = BigInt(planId);
      const [until, active, price] = await Promise.all([
        chain.read<bigint>(contract, plansAbi, 'paidUntil', [account, id], tag),
        chain.read<boolean>(contract, plansAbi, 'active', [account, id], tag),
        chain.read<bigint>(contract, plansAbi, 'price', [id], tag),
      ]);
      if (until === null || active === null || price === null) throw new Error(`plans: plan ${planId} unreadable`);
      plans.push({ planId, id: p.id, paidUntil: Number(until), active, price: price.toString() });
    }
    const held = await balance;
    if (held === null) throw new Error('plans: balance unreadable');
    const best = plans.filter((p) => p.active).at(-1);
    const report: AccountPlans = {
      contract,
      account,
      block,
      current: best?.id ?? config.pricing.plans[0]!.id,
      balance: held.toString(),
      plans,
      checkedAt: this.now(),
    };
    this.cache.delete(account);
    this.cache.set(account, report);
    if (this.cache.size > lim.maxCachedAccounts) this.cache.delete(this.cache.keys().next().value!);
    return report;
  }
}
