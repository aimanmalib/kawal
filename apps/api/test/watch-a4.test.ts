// A4 (PRD 4.8) offline: the verdict history the API writes, and the watcher's held-token check against a
// scripted balanceOf. A first run starts after the history; only holders of a worsened token are alerted.
import { describe, expect, it } from 'vitest';
import { decodeFunctionData, encodeFunctionResult } from 'viem';
import { loadConfig } from '../src/config.js';
import { erc20Abi } from '../src/engine/abi.js';
import { Chain } from '../src/engine/chain.js';
import type { RpcCall } from '../src/engine/rpc.js';
import { createI18n } from '../src/i18n.js';
import { alertTitle } from '../src/watch/feed.js';
import { holdingAlerts } from '../src/watch/holdings.js';
import { VerdictLog } from '../src/watch/verdicts.js';

const config = loadConfig();
const TOKEN = '0x00000000000000000000000000000000000000a0';
const OTHER_TOKEN = '0x00000000000000000000000000000000000000a1';
const HOLDER = '0x00000000000000000000000000000000000000b1';
const EMPTY = '0x00000000000000000000000000000000000000b2';
const BROKEN = '0x00000000000000000000000000000000000000b3';

function memState() {
  const m = new Map<string, string>();
  return { get: (n: string) => m.get(n) ?? null, set: (n: string, v: string) => void m.set(n, v), m };
}

/** balanceOf: HOLDER has 5 of each token, EMPTY has none, BROKEN reverts. */
const rpc: RpcCall = async (_url, method, params) => {
  if (method !== 'eth_call') throw new Error(method);
  const call = (params as [{ data: `0x${string}` }])[0];
  const { args } = decodeFunctionData({ abi: erc20Abi, data: call.data });
  const who = String(args?.[0]).toLowerCase();
  if (who === BROKEN) throw new Error('execution reverted');
  return encodeFunctionResult({ abi: erc20Abi, functionName: 'balanceOf', result: who === HOLDER ? 5n : 0n });
};

describe('VerdictLog', () => {
  it('records only worsening changes, and ignores reports from older blocks', () => {
    const log = new VerdictLog(':memory:', () => 1000);
    expect(log.record(TOKEN, 1, 100)).toBe(false); // first verdict: nothing to compare with
    expect(log.record(TOKEN, 2, 110)).toBe(true);
    expect(log.record(TOKEN, 1, 120)).toBe(false); // better
    expect(log.record(TOKEN, 3, 105)).toBe(false); // older block than the stored one
    expect(log.record(TOKEN.toUpperCase().replace('0X', '0x'), 3, 130)).toBe(true);
    expect(log.changesAfter(0, 10)).toEqual([
      { seq: 1, token: TOKEN, from: 1, to: 2, block: 110 },
      { seq: 2, token: TOKEN, from: 1, to: 3, block: 130 },
    ]);
    expect(log.changesAfter(1, 10).map((c) => c.seq)).toEqual([2]);
    expect(log.lastSeq()).toBe(2);
    log.close();
  });
});

describe('holdingAlerts (A4)', () => {
  const setup = () => {
    const verdicts = new VerdictLog(':memory:');
    const watched = new Map([[HOLDER, ['s1', 's2']], [EMPTY, ['s3']], [BROKEN, ['s4']]]);
    const deps = { chain: new Chain('x', rpc, 1000), limits: config.limits.watch, verdicts, watched };
    return { verdicts, deps, state: memState() };
  };

  it('starts after the existing history on a first run', async () => {
    const { verdicts, deps, state } = setup();
    verdicts.record(TOKEN, 1, 1);
    verdicts.record(TOKEN, 3, 2);
    expect(await holdingAlerts(deps, 10, state)).toEqual([]);
    expect(state.get('A4:cursor')).toBe('1');
    expect(await holdingAlerts(deps, 11, state)).toEqual([]);
  });

  it('alerts every subscription of a holder, not empty or unreadable balances, and moves the cursor', async () => {
    const { verdicts, deps, state } = setup();
    await holdingAlerts(deps, 10, state);
    verdicts.record(TOKEN, 1, 11);
    verdicts.record(TOKEN, 2, 12);
    verdicts.record(OTHER_TOKEN, 2, 12);
    verdicts.record(OTHER_TOKEN, 3, 13);
    const alerts = await holdingAlerts(deps, 14, state);
    expect(alerts.map((a) => [a.subId, a.params.token, a.params.level])).toEqual([
      ['s1', TOKEN, 'caution'],
      ['s2', TOKEN, 'caution'],
      ['s1', OTHER_TOKEN, 'danger'],
      ['s2', OTHER_TOKEN, 'danger'],
    ]);
    expect(alerts[0]).toMatchObject({ code: 'A4', block: 14, tx: null, key: `${TOKEN}:1`, params: { owner: HOLDER, from: 1, to: 2, balance: '5' } });
    expect(state.get('A4:cursor')).toBe('2');
    expect(await holdingAlerts(deps, 15, state)).toEqual([]);
  });

  it('reads at most holdingReadsPerCheck balances, but always one change', async () => {
    const { verdicts, deps, state } = setup();
    await holdingAlerts(deps, 10, state);
    for (const t of [TOKEN, OTHER_TOKEN]) {
      verdicts.record(t, 1, 11);
      verdicts.record(t, 2, 12);
    }
    const tight = { ...deps, limits: { ...deps.limits, holdingReadsPerCheck: 1 } };
    expect((await holdingAlerts(tight, 13, state)).map((a) => a.params.token)).toEqual([TOKEN, TOKEN]);
    expect((await holdingAlerts(tight, 14, state)).map((a) => a.params.token)).toEqual([OTHER_TOKEN, OTHER_TOKEN]);
  });
});

describe('A4 title', () => {
  it('names both verdicts in each language', () => {
    const i18n = createI18n(config.i18n);
    const en = i18n.translator('en');
    const ms = i18n.translator('ms');
    const row = { seq: 1, subId: 's1', code: 'A4', block: 14, tx: null, created: 0, params: { owner: HOLDER, token: TOKEN, from: 1, to: 3, balance: '5', level: 'danger' } };
    expect(alertTitle(row, en)).toBe(`${HOLDER} holds ${TOKEN}; its check went from "${en('token.verdict.1')}" to "${en('token.verdict.3')}"`);
    expect(alertTitle(row, ms)).toContain(ms('token.verdict.3'));
    expect(ms('token.verdict.3')).not.toBe(en('token.verdict.3'));
  });
});
