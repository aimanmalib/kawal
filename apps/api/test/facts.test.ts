// Facts read from the fork for the rules: recipients, target, owner powers, pool liquidity.
import { encodeAbiParameters, toFunctionSelector } from 'viem';
import { describe, expect, it } from 'vitest';
import type { Mainnet } from '../src/config.js';
import { Chain } from '../src/engine/chain.js';
import type { RpcCall } from '../src/engine/rpc.js';
import { gatherFacts } from '../src/rules/facts.js';
import { FROM, NOW, POOL, preview, rules, SPENDER, TARGET, TOKEN, tokenRow, transfer } from './rules-fixtures.js';

const WQIE = '0x0000000000000000000000000000000000000a01';
const USDC = '0x0000000000000000000000000000000000000a02';
const FACTORY = '0x0000000000000000000000000000000000000a03';
const IMPL = '0x0000000000000000000000000000000000000a04';
const OWNER = '0x0000000000000000000000000000000000000a05';
const mainnet = {
  tokens: { wqie: { address: WQIE, symbol: 'WQIE', decimals: 18 }, qusdc: { address: USDC, symbol: 'QUSDC', decimals: 6 } },
  stables: ['qusdc'],
  qiedex: { factory: FACTORY },
} as unknown as Mainnet;

const word = (types: string, values: unknown[]) => encodeAbiParameters([{ type: types }] as never, values as never);
const sel = (sig: string) => toFunctionSelector(`function ${sig}`);
const TAG = '0x64';

function fakeChain(state: { code?: Record<string, string>; nonce?: Record<string, number>; balance?: Record<string, bigint>; calls?: Record<string, string>; slots?: Record<string, string> }) {
  const rpc: RpcCall = async (_u, method, params) => {
    const [a] = params as [Record<string, string> | string];
    if (method === 'eth_getCode') return state.code?.[a as string] ?? '0x';
    if (method === 'eth_getTransactionCount') return `0x${(state.nonce?.[a as string] ?? 0).toString(16)}`;
    if (method === 'eth_getBalance') return `0x${(state.balance?.[a as string] ?? 0n).toString(16)}`;
    if (method === 'eth_getStorageAt') return state.slots?.[a as string] ?? `0x${'0'.repeat(64)}`;
    if (method === 'eth_call') {
      const { to, data } = a as Record<string, string>;
      const out = state.calls?.[`${to}:${data}`] ?? state.calls?.[`${to}:${(data ?? '').slice(0, 10)}`];
      if (out === undefined) throw new Error('execution reverted');
      return out;
    }
    throw new Error(`unexpected ${method}`);
  };
  return new Chain('http://fork', rpc, 100);
}

describe('gatherFacts', () => {
  it('reads recipients of QIE and tokens at block N', async () => {
    const p = preview({
      native: [{ address: SPENDER, before: '0', after: '5', delta: '5' }],
      events: [transfer(TOKEN, FROM, POOL, 1n), transfer(TOKEN, POOL, FROM, 1n)],
    });
    const chain = fakeChain({ code: { [POOL]: '0x60' }, nonce: { [POOL]: 1 }, balance: { [POOL]: 7n } });
    const f = await gatherFacts(chain, p, 0n, mainnet, rules, TAG, NOW);
    expect(f.recipients).toEqual([
      { address: SPENDER, nonce: 0, hasCode: false, balance: 0n },
      { address: POOL, nonce: 1, hasCode: true, balance: 7n },
    ]);
  });

  it('reads the target: verification from the preview, creation time and the EIP-1967 slot', async () => {
    const p = preview({ contracts: { [TARGET]: { verified: false, name: null } } });
    const chain = fakeChain({ code: { [TARGET]: '0x60' }, slots: { [TARGET]: `0x${IMPL.slice(2).padStart(64, '0')}` } });
    const source = { get: async () => ({ verified: true, name: null, abi: null }), createdAt: async () => NOW - 60 };
    const f = await gatherFacts(chain, p, 1n, mainnet, rules, TAG, NOW, source);
    expect(f.target).toEqual({ address: TARGET, hasCode: true, verified: false, createdAt: NOW - 60, proxyTarget: IMPL });
    expect(f.value).toBe(1n);
  });

  it('asks the explorer when the preview did not touch the target, and reports a wallet target plainly', async () => {
    const chain = fakeChain({ code: { [TARGET]: '0x60' } });
    const f = await gatherFacts(chain, preview(), 0n, mainnet, rules, TAG, NOW, { get: async () => ({ verified: true, name: null, abi: null }) });
    expect(f.target).toMatchObject({ verified: true, createdAt: null, proxyTarget: null });
    const eoa = await gatherFacts(fakeChain({}), preview(), 0n, mainnet, rules, TAG, NOW);
    expect(eoa.target).toEqual({ address: TARGET, hasCode: false, verified: null, createdAt: null, proxyTarget: null });
  });

  it('finds owner-power selectors in token code only when owner() is set', async () => {
    const code = `0x6080${'63' + sel('mint(address,uint256)').slice(2)}00${'63' + sel('transfer(address,uint256)').slice(2)}`;
    const p = preview({ tokens: [tokenRow(1n, 1n)] });
    const owned = fakeChain({ code: { [TOKEN]: code }, calls: { [`${TOKEN}:${sel('owner()')}`]: word('address', [OWNER]) } });
    expect((await gatherFacts(owned, p, 0n, mainnet, rules, TAG, NOW)).ownerPowers).toEqual([
      { token: TOKEN, owner: OWNER, functions: ['mint(address,uint256)'] },
    ]);
    const renounced = fakeChain({ code: { [TOKEN]: code }, calls: { [`${TOKEN}:${sel('owner()')}`]: word('address', ['0x0000000000000000000000000000000000000000']) } });
    expect((await gatherFacts(renounced, p, 0n, mainnet, rules, TAG, NOW)).ownerPowers).toEqual([]);
    const noOwner = fakeChain({ code: { [TOKEN]: code } });
    expect((await gatherFacts(noOwner, p, 0n, mainnet, rules, TAG, NOW)).ownerPowers).toEqual([]);
  });

  it('values the main pool: 2 × WQIE reserve, else 2 × stable reserve at the oracle price, else none', async () => {
    const getPair = (quote: string) => `${FACTORY}:${sel('getPair(address,address)')}${TOKEN.slice(2).padStart(64, '0')}${quote.slice(2).padStart(64, '0')}`;
    const reserves = (r0: bigint, r1: bigint) => encodeAbiParameters([{ type: 'uint112' }, { type: 'uint112' }, { type: 'uint32' }], [r0, r1, 0]);
    const p = preview({ tokens: [tokenRow(1n, 1n)], usd: { qie: { feed: '0x', price: 0.25, updatedAt: NOW, ageSeconds: 0 }, tokens: {} } });

    const viaWqie = fakeChain({
      calls: { [getPair(WQIE)]: word('address', [POOL]), [`${POOL}:${sel('token0()')}`]: word('address', [WQIE]), [`${POOL}:${sel('getReserves()')}`]: reserves(300n * 10n ** 18n, 9n) },
    });
    expect((await gatherFacts(viaWqie, p, 0n, mainnet, rules, TAG, NOW)).liquidity).toEqual([{ token: TOKEN, pair: POOL, qieWei: 600n * 10n ** 18n }]);

    const zero = word('address', ['0x0000000000000000000000000000000000000000']);
    const viaStable = fakeChain({
      calls: { [getPair(WQIE)]: zero, [getPair(USDC)]: word('address', [POOL]), [`${POOL}:${sel('token0()')}`]: word('address', [TOKEN]), [`${POOL}:${sel('getReserves()')}`]: reserves(9n, 50n * 10n ** 6n) },
    });
    // 50 USDC at 0.25 USD per QIE = 200 QIE; the pool is worth twice that.
    expect((await gatherFacts(viaStable, p, 0n, mainnet, rules, TAG, NOW)).liquidity).toEqual([{ token: TOKEN, pair: POOL, qieWei: 400n * 10n ** 18n }]);

    const none = fakeChain({ calls: { [getPair(WQIE)]: zero, [getPair(USDC)]: zero } });
    expect((await gatherFacts(none, p, 0n, mainnet, rules, TAG, NOW)).liquidity).toEqual([{ token: TOKEN, pair: null, qieWei: 0n }]);
  });
});
