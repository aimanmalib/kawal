// A4 (PRD 4.8): a token's verdict got worse and a watched address still holds it. The API records verdicts
// (verdicts.ts); each market check reads the changes after the A4 cursor and asks balanceOf for every watched
// address. Reads are capped at `holdingReadsPerCheck`, but the first change of a check is always read in full,
// so the cursor always moves. A balance that cannot be read counts as not held for that change.
import type { Hex } from 'viem';
import type { Limits } from '../config.js';
import { erc20Abi } from '../engine/abi.js';
import type { Chain } from '../engine/chain.js';
import { mapLimited } from '../engine/map-limited.js';
import type { MarketState } from './market.js';
import type { NewAlert } from './store.js';
import type { VerdictLog } from './verdicts.js';

export interface HoldingDeps {
  chain: Chain;
  limits: Limits['watch'];
  verdicts: Pick<VerdictLog, 'changesAfter' | 'lastSeq'>;
  /** Watched address → subscription ids. */
  watched: Map<string, string[]>;
}

export async function holdingAlerts(d: HoldingDeps, block: number, state: MarketState): Promise<NewAlert[]> {
  const saved = state.get('A4:cursor');
  if (saved === null) {
    state.set('A4:cursor', String(d.verdicts.lastSeq()));
    return [];
  }
  const addresses = [...d.watched.keys()];
  const per = d.limits.holdingReadsPerCheck;
  const changes = d.verdicts.changesAfter(Number(saved), Math.max(1, Math.floor(per / Math.max(1, addresses.length))));
  if (changes.length === 0) return [];
  const tag = ('0x' + block.toString(16)) as Hex;
  const out: NewAlert[] = [];
  for (const c of changes) {
    const balances = await mapLimited(addresses, d.limits.blockReadConcurrency, (a) => d.chain.read<bigint>(c.token, erc20Abi, 'balanceOf', [a], tag));
    addresses.forEach((owner, i) => {
      const balance = balances[i];
      if (balance === null || balance === undefined || balance === 0n) return;
      for (const subId of d.watched.get(owner) ?? []) {
        out.push({
          subId, code: 'A4', block, tx: null, key: `${c.token}:${c.seq}`,
          params: { owner, token: c.token, from: c.from, to: c.to, balance: balance.toString(), level: c.to >= 3 ? 'danger' : 'caution' },
        });
      }
    });
  }
  state.set('A4:cursor', String(changes[changes.length - 1]!.seq));
  return out;
}
