// The pure parts of scripts/measure-oracle.ts, on the calldata and event of the real guarded buy
// 0xc392…502c on QIE mainnet, word for word.
import { describe, expect, it } from 'vitest';
import { BUY_SELECTOR, GUARDED_SWAP_TOPIC, decodeBuyGuard, findGuardedSwap, oracleLines, units } from '../../../scripts/lib/oracle-evidence.ts';

const ROUTER = '0xf1Cb8268B40Cc6cb11B5eaa1D2A2c0489600C17A';
// 32-byte ABI words, written short so the fixture reads as numbers and addresses.
const word = (hex: string) => hex.padStart(64, '0');
const DEMO = '4ddb5933824e9b77ad213eacca9f717eda3b0030';
const WQIE = '0087904d95bee9e5f24dc8852804b547981a9139';
const QUSDC = '3f43da82ec9a4f5285f10faf1f26eca7319e5da5';
// buy(path, (minOut 75875, maxTax 100, maxOracleDev 1000, probe 100, maxOracleAge 86400), to, deadline), path = [WQIE, QUSDC]
const INPUT =
  BUY_SELECTOR +
  ['100', '12863', '64', '3e8', '64', '15180', DEMO, '6afc2fa4', '2', WQIE, QUSDC].map(word).join('');
const LOG = {
  address: ROUTER.toLowerCase(),
  topics: [GUARDED_SWAP_TOPIC, '0x' + word(DEMO), '0x' + word(WQIE), '0x' + word(QUSDC)],
  // to, amountIn (0.5 QIE), delivered 75876, buy tax 0, sell tax 0, oracle shortfall 125 bps, probe 100 bps
  data: '0x' + [DEMO, '6f05b59d3b20000', '12864', '0', '0', '7d', '64'].map(word).join(''),
};

describe('oracle evidence', () => {
  it('reads the Guard a buy was signed with', () => {
    expect(decodeBuyGuard(INPUT)).toEqual({ minOut: 75875n, maxTaxBps: 100, maxOracleDevBps: 1000, probeBps: 100, maxOracleAge: 86400 });
  });

  it('is null for a call that is not a buy', () => {
    expect(decodeBuyGuard('0xa9059cbb' + INPUT.slice(10))).toBeNull();
  });

  it('reads the GuardedSwap event of the router only', () => {
    const e = findGuardedSwap([{ ...LOG, address: '0x0000000000000000000000000000000000000001' }, LOG], ROUTER);
    expect(e).toMatchObject({ tokenOut: '0x' + QUSDC, amountIn: 500000000000000000n, delivered: 75876n, oracleDevBps: 125, probeBps: 100 });
    expect(findGuardedSwap([{ ...LOG, address: '0x0000000000000000000000000000000000000001' }], ROUTER)).toBeNull();
  });

  it('keeps every digit of a token amount', () => {
    expect(units(75876n, 6)).toBe('0.075876');
    expect(units(2_500_000n, 6)).toBe('2.5');
    expect(units(7n, 0)).toBe('7');
  });

  const facts = (feedMatches: boolean, maxOracleDevBps: number) =>
    oracleLines({
      router: ROUTER,
      block: 1,
      feeds: [{ symbol: 'WQIE', feedName: 'QIE', feed: '0xfeed', matchesConfig: feedMatches }],
      stables: [
        { symbol: 'A', stable: true },
        { symbol: 'B', stable: false },
      ],
      tx: { hash: '0xabc', block: 2, guard: { ...decodeBuyGuard(INPUT)!, maxOracleDevBps }, event: findGuardedSwap([LOG], ROUTER)!, tokenOutSymbol: 'QUSDC', tokenOutDecimals: 6 },
    });

  it('says what was measured, and says so when the chain disagrees with config', () => {
    const lines = facts(true, 1000);
    expect(lines[0]).toContain('the QIE Oracle price feed for QIE (the address in config/mainnet.json)');
    expect(lines[1]).toContain('1 of 2 (A, B (false))');
    expect(lines[2]).toContain('oracle limit of 1000 bps (10.00%)');
    expect(lines[2]).toMatch(/oracle check on$/);
    expect(lines[3]).toContain('shortfall of 125 bps (1.25%)');
    expect(lines[3]).toContain('0.075876 QUSDC');
    expect(facts(false, 1000)[0]).toContain('NOT the address');
    expect(facts(true, 10_000)[2]).toMatch(/oracle check off$/);
  });
});
