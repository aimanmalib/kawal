// config/pages.json (decision 0071): the server picks a page by its `path`, the app by its router; both must name the
// same page for every path, and the title the app sets must be the one the server wrote.
import { describe, expect, it } from 'vitest';
import pages from '../../../config/pages.json';
import { translate } from '../src/lib/i18n';
import { pageTitle } from '../src/lib/pages';
import { parseRoute } from '../src/lib/router';

const serverPage = (path: string) => Object.entries(pages.pages).find(([, p]) => p.path !== null && new RegExp(p.path).test(path))?.[0] ?? 'notFound';
const TOKEN = '0x' + 'ab'.repeat(20);

describe('config/pages.json', () => {
  it.each([
    '/', '/tx', '/tx/', `/tx/0x${'cd'.repeat(32)}`, `/token/${TOKEN}`, '/token/not-an-address', '/tokens', '/swap', '/approvals', '/approvals/alice.qie',
    '/lend', `/lend/${TOKEN}`, '/watch', '/status', '/stats', '/docs', '/judge', '/pitch', '/plans', '/no-such-page',
  ])('names the page the router opens at %s', (path) => {
    expect(serverPage(path)).toBe(parseRoute(path).page);
  });

  it('gives every route of the app an entry', () => {
    const names = ['home', 'tx', 'txRecord', 'token', 'tokens', 'swap', 'approvals', 'lend', 'watch', 'status', 'stats', 'docs', 'judge', 'pitch', 'plans', 'notFound'];
    expect(Object.keys(pages.pages).sort()).toEqual(names.sort());
  });

  it('titles a page by name, the home and token pages whole, in both languages', () => {
    const en = (key: string, vars?: Record<string, string | number>) => translate('en', key, vars);
    const ms = (key: string, vars?: Record<string, string | number>) => translate('ms', key, vars);
    expect(pageTitle({ page: 'judge' }, en)).toBe(`${en('web.judge.title')} · Kawal`);
    expect(pageTitle({ page: 'plans' }, ms)).toBe(`${ms('web.plans.title')} · Kawal`);
    expect(pageTitle({ page: 'home' }, en)).toBe(en('web.og.title'));
    expect(pageTitle({ page: 'token', address: TOKEN }, en)).toBe(en('web.og.tokenTitle', { address: TOKEN }));
    expect(pageTitle({ page: 'notFound' }, en)).toBe(`${en('web.notFound.title')} · Kawal`);
  });
});
