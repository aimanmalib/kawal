// Every rule R01–R16 (PRD 4.5): one case that fires it and one that must not.
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { evaluate } from '../src/rules/evaluate.js';
import type { Warning } from '../src/rules/types.js';
import { approval, facts, feed, FROM, NOW, POOL, preview, ROUTER, rules, SPENDER, TARGET, TOKEN, tokenRow, transfer } from './rules-fixtures.js';

type P = Parameters<typeof evaluate>[0];
type F = Parameters<typeof evaluate>[1];
const run = (p: P, f: F = facts()) => evaluate(p, f, rules, ROUTER);
const ids = (ws: Warning[]) => ws.map((w) => `${w.id}:${w.level}`);
const only = (ws: Warning[], id: string) => ws.filter((w) => w.id === id);
const UNLIMITED = (2n ** 256n - 1n).toString();
const contract = (over: Partial<NonNullable<F['target']>> = {}) => ({
  target: { address: TARGET, hasCode: true, verified: true, createdAt: NOW - 10 * 86_400, proxyTarget: null, ...over },
});

describe('rules engine', () => {
  it('config/rules.json holds exactly R01–R16 with English and Malay text', () => {
    const config = loadConfig();
    const want = Array.from({ length: 16 }, (_, i) => `R${String(i + 1).padStart(2, '0')}`);
    expect(Object.keys(config.rules).sort()).toEqual(want);
    for (const lang of ['en', 'ms']) {
      const texts = config.i18n[lang]!.rules as Record<string, { title: string; detail: string }>;
      expect(Object.keys(texts).sort()).toEqual(want);
    }
  });

  it('a quiet transaction raises nothing', () => {
    expect(run(preview(), facts(contract()))).toEqual([]);
  });

  it('R01 unlimited approval: caution, danger with R02 or R04; not for a bounded amount', () => {
    expect(ids(run(preview({ approvals: [approval({ amount: UNLIMITED, unlimited: true })] })))).toEqual(['R01:caution']);
    expect(ids(run(preview({ approvals: [approval({ amount: UNLIMITED, spenderHasCode: false })] })))).toEqual(['R01:danger', 'R02:danger']);
    expect(ids(run(preview({ approvals: [approval({ amount: UNLIMITED, spenderVerified: false })] })))).toEqual(['R01:danger', 'R04:caution']);
    expect(run(preview({ approvals: [approval({ amount: (2n ** 255n - 1n).toString() })] }))).toEqual([]);
  });

  it('R02 approval to an address without code; not to a contract, not for a revoke', () => {
    expect(ids(run(preview({ approvals: [approval({ spenderHasCode: false, spenderVerified: null })] })))).toEqual(['R02:danger']);
    expect(run(preview({ approvals: [approval()] }))).toEqual([]);
    expect(run(preview({ approvals: [approval({ spenderHasCode: false, approved: false, amount: '0' })] }))).toEqual([]);
  });

  it('R03 setApprovalForAll(true); not when it is revoked', () => {
    const op = approval({ kind: 'operator', amount: null, unlimited: true });
    const [w] = run(preview({ approvals: [op] }));
    expect(w).toMatchObject({ id: 'R03', level: 'caution', subject: SPENDER });
    expect(run(preview({ approvals: [{ ...op, approved: false, unlimited: false }] }))).toEqual([]);
  });

  it('R04 approved contract with unverified source; not when verification is unknown', () => {
    expect(ids(run(preview({ approvals: [approval({ spenderVerified: false })] })))).toEqual(['R04:caution']);
    expect(run(preview({ approvals: [approval({ spenderVerified: null })] }))).toEqual([]);
  });

  it('R05 recipient that never transacted, has no code and held no QIE; not an active one', () => {
    const r = { address: SPENDER, nonce: 0, hasCode: false, balance: 0n };
    expect(run(preview(), facts({ recipients: [r] }))).toEqual([{ id: 'R05', level: 'info', subject: SPENDER, params: { address: SPENDER } }]);
    expect(run(preview(), facts({ recipients: [{ ...r, nonce: 3 }] }))).toEqual([]);
    expect(run(preview(), facts({ recipients: [{ ...r, balance: 1n }] }))).toEqual([]);
    expect(run(preview(), facts({ recipients: [{ ...r, hasCode: true }] }))).toEqual([]);
  });

  it('R06 target created less than a day ago; not an older one or an unknown age', () => {
    expect(run(preview(), facts(contract({ createdAt: NOW - 5 * 3600 })))).toEqual([
      { id: 'R06', level: 'caution', subject: TARGET, params: { address: TARGET, hours: 5 } },
    ]);
    expect(run(preview(), facts(contract({ createdAt: NOW - 86_400 })))).toEqual([]);
    expect(run(preview(), facts(contract({ createdAt: null })))).toEqual([]);
  });

  it('R07 measured tax: info above 0, caution at 10%, danger at 50%; nothing when nothing is lost', () => {
    const viaBalance = (received: bigint) => run(preview({ tokens: [tokenRow(received, 1000n)] }));
    expect(only(viaBalance(990n), 'R07')).toEqual([{ id: 'R07', level: 'info', subject: TOKEN, params: { token: TOKEN, percent: '1' } }]);
    expect(ids(viaBalance(900n))).toEqual(['R07:caution']);
    expect(ids(viaBalance(500n))).toEqual(['R07:danger']);
    expect(viaBalance(1000n)).toEqual([]);
    expect(viaBalance(1010n)).toEqual([]); // a positive rebase is not a tax
  });

  it('R07 fee split: the pool also pays a fee address on a buy; the sender pays a fee address on a sell', () => {
    const buy = preview({ events: [transfer(TOKEN, POOL, FROM, 800n), transfer(TOKEN, POOL, TOKEN, 200n)] });
    expect(only(run(buy), 'R07')[0]).toMatchObject({ level: 'caution', params: { percent: '20' } });
    const sell = preview({ to: ROUTER, events: [transfer(TOKEN, FROM, POOL, 940n), transfer(TOKEN, FROM, TOKEN, 60n)] });
    expect(only(run(sell), 'R07')[0]).toMatchObject({ level: 'info', params: { percent: '6' } });
    // Paying two people through some other contract is not a tax.
    expect(run(preview({ events: [transfer(TOKEN, FROM, POOL, 940n), transfer(TOKEN, FROM, SPENDER, 60n)] }))).toEqual([]);
    expect(run(preview({ events: [transfer(TOKEN, POOL, FROM, 1000n)] }))).toEqual([]);
  });

  it('R08 trade price below the oracle value: caution at 2%, danger at 10%; skipped for pool-priced legs', () => {
    const swap = (usdcOut: bigint, source: 'stable' | 'pair' = 'stable') =>
      preview({
        native: [{ address: FROM, before: '0', after: '0', delta: (-(10n ** 18n) - 21_000n).toString(), gasCost: '21000' }],
        tokens: [{ ...tokenRow(usdcOut, usdcOut), decimals: 6 }],
        usd: { qie: feed(60, 0.2), tokens: { [TOKEN]: { price: 1, source } } },
      });
    expect(only(run(swap(190_000n)), 'R08')).toEqual([{ id: 'R08', level: 'caution', subject: null, params: { percent: '5' } }]);
    expect(only(run(swap(150_000n)), 'R08')[0]!.level).toBe('danger');
    expect(only(run(swap(197_000n)), 'R08')).toEqual([]);
    expect(only(run(swap(150_000n, 'pair')), 'R08')).toEqual([]);
  });

  it('R09 oracle price older than maxAge when a price is used; not a fresh one', () => {
    const priced = (age: number) => preview({ usd: { qie: feed(age), tokens: { [TOKEN]: { price: 1, source: 'stable' } } } });
    expect(run(priced(7200))).toEqual([{ id: 'R09', level: 'info', subject: feed(0).feed, params: { minutes: 120, hours: 2 } }]);
    expect(run(priced(600))).toEqual([]);
    expect(run(preview({ usd: { qie: feed(7200), tokens: {} } }))).toEqual([]); // nothing priced
  });

  it('R10 revert with the reason; not on success', () => {
    expect(run(preview({ success: false, revertReason: 'K' }))).toEqual([{ id: 'R10', level: 'danger', subject: TARGET, params: { reason: 'K' } }]);
    expect(run(preview({ success: true }))).toEqual([]);
  });

  it('R11 QIE sent to an unverified contract; not to a verified one, not without value, not on revert', () => {
    expect(ids(run(preview(), facts({ value: 1n, ...contract({ verified: false }) })))).toEqual(['R11:info']);
    expect(run(preview(), facts({ value: 1n, ...contract() }))).toEqual([]);
    expect(run(preview(), facts({ value: 0n, ...contract({ verified: false }) }))).toEqual([]);
    expect(ids(run(preview({ success: false }), facts({ value: 1n, ...contract({ verified: false }) })))).toEqual(['R10:danger']);
  });

  it('R12 failed test sale; not a sellable token', () => {
    expect(run(preview(), facts({ sellChecks: [{ token: TOKEN, sellable: false, reason: 'TRANSFER_FAILED' }] }))).toEqual([
      { id: 'R12', level: 'danger', subject: TOKEN, params: { token: TOKEN, reason: 'TRANSFER_FAILED' } },
    ]);
    expect(run(preview(), facts({ sellChecks: [{ token: TOKEN, sellable: true, reason: null }] }))).toEqual([]);
  });

  it('R13 owner powers; none listed means none raised', () => {
    const powers = [{ token: TOKEN, owner: SPENDER, functions: ['mint(address,uint256)', 'pause()'] }];
    expect(run(preview({ names: { [TOKEN]: 'TKN' } }), facts({ ownerPowers: powers }))).toEqual([
      { id: 'R13', level: 'caution', subject: TOKEN, params: { token: 'TKN', functions: 'mint(address,uint256), pause()' } },
    ]);
    expect(run(preview(), facts({ ownerPowers: [] }))).toEqual([]);
  });

  it('R14 EIP-1967 proxy; not a plain contract', () => {
    expect(ids(run(preview(), facts(contract({ proxyTarget: SPENDER }))))).toEqual(['R14:info']);
    expect(run(preview(), facts(contract()))).toEqual([]);
  });

  it('R15 main pool below the minimum or missing; not a deep pool', () => {
    const wei = (qie: bigint) => qie * 10n ** 18n;
    expect(run(preview(), facts({ liquidity: [{ token: TOKEN, pair: POOL, qieWei: wei(120n) }] }))).toEqual([
      { id: 'R15', level: 'info', subject: TOKEN, params: { token: TOKEN, liquidity: '120', minimum: '500' } },
    ]);
    expect(ids(run(preview(), facts({ liquidity: [{ token: TOKEN, pair: null, qieWei: 0n }] })))).toEqual(['R15:info']);
    expect(run(preview(), facts({ liquidity: [{ token: TOKEN, pair: POOL, qieWei: wei(500n) }] }))).toEqual([]);
  });

  it('R16 preview more than maxBlocksBehind old at signing; not within it, not outside the swap flow', () => {
    expect(run(preview({ block: 100 }), facts({ currentBlock: 106 }))).toEqual([{ id: 'R16', level: 'info', subject: null, params: { blocks: 6 } }]);
    expect(run(preview({ block: 100 }), facts({ currentBlock: 105 }))).toEqual([]);
    expect(run(preview({ block: 100 }))).toEqual([]);
  });

  it('orders danger first, then by id', () => {
    const ws = run(preview({ success: false, approvals: [approval({ kind: 'operator', amount: null })] }), facts(contract({ proxyTarget: SPENDER })));
    expect(ids(ws)).toEqual(['R10:danger', 'R03:caution', 'R14:info']);
  });
});
