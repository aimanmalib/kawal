// A frozen rule set and synthetic previews for the rules tests. Thresholds here are fixed on purpose so the
// tests keep passing when config/rules.json is retuned.
import type { Rules } from '../src/config.js';
import type { Preview } from '../src/engine/preview.js';
import { emptyFacts, type RuleFacts } from '../src/rules/types.js';

export const rules: Rules = {
  R01: { level: 'caution', escalatedLevel: 'danger', unlimitedMin: (2n ** 255n).toString() },
  R02: { level: 'danger' },
  R03: { level: 'caution' },
  R04: { level: 'caution' },
  R05: { level: 'info', maxRecipients: 3 },
  R06: { level: 'caution', maxAgeSeconds: 86_400 },
  R07: { level: 'info', steps: [{ minBps: 1000, level: 'caution' }, { minBps: 5000, level: 'danger' }] },
  R08: { level: 'caution', minBps: 200, steps: [{ minBps: 1000, level: 'danger' }] },
  R09: { level: 'info', maxAgeSeconds: 3600 },
  R10: { level: 'danger' },
  R11: { level: 'info' },
  R12: { level: 'danger' },
  R13: { level: 'caution', functions: ['mint(address,uint256)', 'pause()'], maxTokens: 2 },
  R14: { level: 'info', slots: { implementation: `0x${'36'.repeat(32)}` } },
  R15: { level: 'info', minLiquidityQie: '500', maxTokens: 2 },
  R16: { level: 'info', maxBlocksBehind: 5 },
};

export const FROM = '0x00000000000000000000000000000000000000f1';
export const TARGET = '0x00000000000000000000000000000000000000aa';
export const TOKEN = '0x00000000000000000000000000000000000000bb';
export const POOL = '0x00000000000000000000000000000000000000cc';
export const SPENDER = '0x00000000000000000000000000000000000000dd';
export const ROUTER = '0x00000000000000000000000000000000000000ee';
export const NOW = 1_800_000_000;

export function preview(over: Partial<Preview> = {}): Preview {
  return {
    mode: 'fork',
    chainId: 1990,
    block: 100,
    from: FROM,
    to: TARGET,
    assumeFunded: false,
    success: true,
    revertReason: null,
    gasUsed: '21000',
    gasPrice: '1',
    native: [],
    tokens: [],
    nfts: [],
    approvals: [],
    calls: [],
    events: [],
    warnings: [],
    names: {},
    usd: { qie: null, tokens: {} },
    contracts: {},
    ...over,
  };
}

export function facts(over: Partial<RuleFacts> = {}): RuleFacts {
  return { ...emptyFacts(NOW, 0n), ...over };
}

export const transfer = (token: string, from: string, to: string, value: bigint) => ({
  address: token,
  name: 'Transfer',
  args: { from, to, value: value.toString() },
});

export const tokenRow = (delta: bigint, logDelta: bigint, token = TOKEN) => ({
  token,
  symbol: 'TKN',
  decimals: 18,
  before: '0',
  after: delta.toString(),
  delta: delta.toString(),
  logDelta: logDelta.toString(),
  difference: (delta - logDelta).toString(),
});

export const approval = (over: Partial<Preview['approvals'][number]> = {}): Preview['approvals'][number] => ({
  token: TOKEN,
  kind: 'erc20',
  spender: SPENDER,
  amount: '1000',
  unlimited: false,
  approved: true,
  spenderHasCode: true,
  spenderVerified: true,
  ...over,
});

export const feed = (ageSeconds: number, price = 0.2) => ({ feed: '0x00000000000000000000000000000000000000fe', price, updatedAt: NOW - ageSeconds, ageSeconds });
