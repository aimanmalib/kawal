import { describe, expect, it } from 'vitest';
import { classify } from '../src/lib/classify';
import { ageParts, bpsToPercent, formatUnits, shortAddress, signed, usd } from '../src/lib/format';
import { parseRoute } from '../src/lib/router';
import { examples } from '../src/lib/examples';
import { validate } from '../src/pages/Tx';

const A = '0x' + 'ab'.repeat(20);

describe('classify', () => {
  it('sorts what is pasted into the home box', () => {
    expect(classify(' ' + A + ' ', 'qie')).toEqual({ kind: 'address', value: A });
    expect(classify('0x' + 'Ab'.repeat(32), 'qie')).toEqual({ kind: 'hash', value: '0x' + 'ab'.repeat(32) });
    expect(classify('0x095ea7b3' + '00'.repeat(64), 'qie').kind).toBe('calldata');
    expect(classify('Alice.QIE', 'qie')).toEqual({ kind: 'name', value: 'alice.qie' });
    expect(classify('', 'qie').kind).toBe('empty');
    expect(classify('<script>', 'qie').kind).toBe('unknown');
    expect(classify('alice.eth', 'qie').kind).toBe('unknown');
    expect(classify('0x123', 'qie').kind).toBe('unknown');
  });
});

describe('format', () => {
  it('formats base units without floating point', () => {
    expect(formatUnits('1234567890000000000000', 18)).toBe('1,234.56789');
    expect(formatUnits('-1500000', 6)).toBe('−1.5');
    expect(formatUnits('1', 18)).toBe('<0.000001');
    expect(formatUnits('0', 18)).toBe('0');
    expect(formatUnits('42', 0)).toBe('42');
    expect(signed('2000000', 6)).toBe('+2');
    expect(signed('-2000000', 6)).toBe('−2');
  });

  it('shortens addresses and formats percent and dollars', () => {
    expect(shortAddress(A)).toBe('0xabab…abab');
    expect(bpsToPercent(1234)).toBe('12.34');
    expect(usd(1234.5)).toBe('$1,234.50');
    expect(usd(-0.05)).toBe('−$0.0500');
    expect(usd(Number.NaN)).toBe('');
  });
});

describe('routes', () => {
  it('maps paths to pages', () => {
    expect(parseRoute('/')).toEqual({ page: 'home' });
    expect(parseRoute('/tx/')).toEqual({ page: 'tx' });
    expect(parseRoute('/tokens')).toEqual({ page: 'tokens' });
    expect(parseRoute('/docs/')).toEqual({ page: 'docs' });
    expect(parseRoute('/token/' + A)).toEqual({ page: 'token', address: A });
    expect(parseRoute('/token/0x12')).toEqual({ page: 'notFound' });
    expect(parseRoute('/admin')).toEqual({ page: 'notFound' });
  });
});

describe('examples', () => {
  it('builds three examples whose links parse to real pages', () => {
    const list = examples();
    expect(list.map((e) => e.key)).toEqual(['approve', 'token', 'board']);
    for (const e of list) expect(parseRoute(e.href.split('?')[0] ?? '').page).not.toBe('notFound');
    const approve = new URLSearchParams(list[0]?.href.split('?')[1]);
    expect(approve.get('data')).toMatch(/^0x095ea7b3[0-9a-f]{64}f{64}$/);
    expect(validate({ from: approve.get('from') ?? '', to: approve.get('to') ?? '', data: approve.get('data') ?? '', value: '0', assumeFunded: false })).toEqual({});
  });
});

describe('transaction form', () => {
  it('names each invalid field', () => {
    expect(validate({ from: 'x', to: '0x1', data: '0xabc', value: '1.5', assumeFunded: false })).toEqual({
      from: 'web.tx.errAddress',
      to: 'web.tx.errAddress',
      data: 'web.tx.errData',
      value: 'web.tx.errValue',
    });
    expect(validate({ from: A, to: '', data: '', value: '', assumeFunded: false })).toEqual({});
    expect(validate({ from: A, to: A, data: '0x', value: '0x0de0b6b3a7640000', assumeFunded: true })).toEqual({});
  });
});

describe('approvals page helpers', () => {
  it('routes /approvals with and without an owner, refusing odd characters', () => {
    expect(parseRoute('/approvals')).toEqual({ page: 'approvals', owner: null });
    expect(parseRoute('/approvals/alice.qie')).toEqual({ page: 'approvals', owner: 'alice.qie' });
    expect(parseRoute('/approvals/0x2d0aecc715e105bc223110387f73c35b04d3d2e6/')).toEqual({ page: 'approvals', owner: '0x2d0aecc715e105bc223110387f73c35b04d3d2e6' });
    expect(parseRoute('/approvals/%3Cb%3E')).toEqual({ page: 'notFound' });
  });

  it('words an age in its largest whole unit', () => {
    expect(ageParts(30)).toEqual({ unit: 'minutes', n: 1 });
    expect(ageParts(7_200)).toEqual({ unit: 'hours', n: 2 });
    expect(ageParts(3 * 86_400 + 5)).toEqual({ unit: 'days', n: 3 });
  });
});
