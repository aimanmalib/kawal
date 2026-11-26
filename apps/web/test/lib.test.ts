import { describe, expect, it } from 'vitest';
import { classify } from '../src/lib/classify';
import { ageParts, bpsToPercent, formatUnits, shortAddress, signed, usd } from '../src/lib/format';
import { parseRoute } from '../src/lib/router';
import { examples } from '../src/lib/examples';
import { factParts, measured, measuredSection, parseMeasured, parseTarget } from '../src/lib/measured';
import measure from '../../../config/measure.json';
import { validate } from '../src/pages/Tx';
import { pluralKey, translate } from '../src/lib/i18n';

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
    expect(parseRoute('/judge')).toEqual({ page: 'judge' });
    expect(parseRoute('/pitch/')).toEqual({ page: 'pitch' });
    expect(parseRoute('/token/' + A)).toEqual({ page: 'token', address: A });
    expect(parseRoute('/tx/0x' + 'AB'.repeat(32))).toEqual({ page: 'txRecord', hash: '0x' + 'ab'.repeat(32) });
    expect(parseRoute('/tx/0x12')).toEqual({ page: 'notFound' });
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

describe('measured', () => {
  it('reads each generated section: title, generated line and bullet facts, without code marks', () => {
    const text = [
      '# Measured',
      '<!-- measure-a:start -->',
      '## First `thing`',
      'Generated by `node x.ts` on 2026-01-01.',
      '- Count: 3 of 5',
      '',
      '| table | rows are not facts |',
      '<!-- measure-a:end -->',
      '<!-- measure-b:start -->',
      'no heading here',
      '<!-- measure-b:end -->',
    ].join('\n');
    expect(parseMeasured(text)).toEqual([{ id: 'measure-a', title: 'First thing', generated: 'Generated by node x.ts on 2026-01-01.', facts: ['Count: 3 of 5'], rows: [] }]);
  });

  it('reads the body rows of a section table, without its header and rule', () => {
    const text = ['<!-- measure-t:start -->', '## T', '| Host | Answer |', '|---|---|', '| `a` | error -1 "x" |', '| b | ok |', '', 'after', '<!-- measure-t:end -->'].join('\n');
    expect(parseMeasured(text)[0]!.rows).toEqual([
      ['a', 'error -1 "x"'],
      ['b', 'ok'],
    ]);
  });

  it('turns markdown links in a fact into link parts, resolving relative ones against the docs base', () => {
    const base = 'https://example.org/repo/docs/';
    expect(factParts('Swaps ([decision 7](decisions/0007-x.md)): 5', base)).toEqual([
      { text: 'Swaps (' },
      { text: 'decision 7', href: 'https://example.org/repo/docs/decisions/0007-x.md' },
      { text: '): 5' },
    ]);
    expect(factParts('See [tx](https://explorer.test/tx/0x1)', base)).toEqual([{ text: 'See ' }, { text: 'tx', href: 'https://explorer.test/tx/0x1' }]);
    expect(factParts('Bad [x](javascript:alert(1)) end', base).some((p) => p.href)).toBe(false);
    expect(factParts('Count: 3 of 5', base)).toEqual([{ text: 'Count: 3 of 5' }]);
  });

  it('leaves no raw markdown link in any fact the judge page and the deck show', () => {
    for (const s of measured) for (const f of s.facts) for (const p of factParts(f, 'https://example.org/docs/')) expect(p.text).not.toMatch(/\]\(/);
  });

  it('reads a 90-day target line back into numbers, and refuses lines it does not know', () => {
    const items = [{ id: 'w', label: 'Wallets: outside' }];
    expect(parseTarget('Wallets: outside: 0 now; target 10 in 90 days (the minimum)', items)).toEqual({ id: 'w', now: 0, target: 10, fromMinimum: true });
    expect(parseTarget('Wallets: outside: 7 now; target 40 in 90 days', items)).toEqual({ id: 'w', now: 7, target: 40, fromMinimum: false });
    expect(parseTarget('Wallets: outside: n/a now; target 10 in 90 days (the minimum)', items)?.now).toBeNull();
    expect(parseTarget('Other: 1 now; target 10 in 90 days', items)).toBeNull();
    expect(parseTarget('Wallets: outside: about 5 now', items)).toBeNull();
  });

  it('can word every 90-day target in docs/MEASURED.md in each language (one set of numbers)', () => {
    const s = measuredSection('measure-milestones');
    expect(s).toBeDefined();
    const rows = s!.facts.map((f) => parseTarget(f, measure.milestones.items));
    expect(rows.every((r) => r !== null)).toBe(true);
    expect(rows.map((r) => r!.id)).toEqual(measure.milestones.items.map((i) => i.id));
  });

  it('finds the sections the judge page and the deck quote in docs/MEASURED.md', () => {
    const ids = measured.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(['measure-gap', 'measure-coverage']));
    for (const s of measured) expect(s.facts.length).toBeGreaterThan(0);
  });
});

describe('pluralKey', () => {
  it('picks the one/other form in English and the only form in Malay', () => {
    expect(translate('en', pluralKey('en', 'web.tokens.moreReasons', 1), { n: 1 })).toBe('+1 more reason');
    expect(translate('en', pluralKey('en', 'web.tokens.moreReasons', 2), { n: 2 })).toBe('+2 more reasons');
    expect(pluralKey('ms', 'web.tokens.moreReasons', 1)).toBe('web.tokens.moreReasons.other');
  });

  it('has a summary line for every reason code the API can count', () => {
    for (const code of ['buyFailed', 'sellFailed', 'severeTax', 'tax', 'ownerPowers', 'topHolder', 'unverified', 'noPool', 'emptyPool'])
      for (const l of ['en', 'ms']) expect(translate(l, pluralKey(l, 'web.tokens.summary.items.' + code, 3), { n: 3 })).toMatch(/^3 token/);
  });
});
