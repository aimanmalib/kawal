// Webhook destinations (PRD 4.8): only public HTTPS hosts, checked when subscribing and again at connect
// time so a name that later resolves to a private address (DNS rebinding) never reaches it.
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { checkWebhookUrl, guardedLookup, isPublicAddress, type Resolver } from '../src/watch/ssrf.js';
import { WatchStore } from '../src/watch/store.js';
import { httpsPoster } from '../src/watch/webhook.js';

const PORTS = [443];
const dns = (table: Record<string, string[]>): Resolver => async (host) => {
  const list = table[host];
  if (!list) throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
  return list.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
};
const TABLE = dns({
  'hooks.example.com': ['93.184.215.14'],
  'v6.example.com': ['2606:4700::6810:85e5'],
  'inside.example.com': ['10.0.0.7'],
  'mixed.example.com': ['93.184.215.14', '192.168.1.10'],
  'meta.example.com': ['169.254.169.254'],
  'loop6.example.com': ['::1'],
  'mapped.example.com': ['::ffff:127.0.0.1'],
});

describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0',
    '224.0.0.1', '255.255.255.255', '198.18.0.1', '192.0.2.1', '::', '::1', 'fc00::1', 'fd12:3456::1', 'fe80::1',
    'ff02::1', '::ffff:10.0.0.1', '::ffff:127.0.0.1', '64:ff9b::a00:1', '2001:db8::1', '2002:a00:1::1', '::ffff:93.184.215.14', 'not-an-ip',
  ])('refuses %s', (ip) => expect(isPublicAddress(ip)).toBe(false));

  it.each(['93.184.215.14', '1.1.1.1', '172.32.0.1', '2606:4700::6810:85e5'])('accepts %s', (ip) =>
    expect(isPublicAddress(ip)).toBe(true),
  );
});

describe('checkWebhookUrl', () => {
  it.each([
    ['not a url', 'invalid'],
    ['http://hooks.example.com/x', 'scheme'],
    ['ftp://hooks.example.com/x', 'scheme'],
    ['https://user:pw@hooks.example.com/x', 'credentials'],
    ['https://hooks.example.com:8080/x', 'port'],
    ['https://localhost/x', 'host'],
    ['https://api.localhost/x', 'host'],
    ['https://printer.local/x', 'host'],
    ['https://127.0.0.1/x', 'private'],
    ['https://2130706433/x', 'private'], // decimal form of 127.0.0.1
    ['https://0x7f.1/x', 'private'], // hex/short form of 127.0.0.1
    ['https://[::1]/x', 'private'],
    ['https://[::ffff:7f00:1]/x', 'private'],
    ['https://169.254.169.254/latest/meta-data', 'private'],
    ['https://10.0.0.1/x', 'private'],
    ['https://inside.example.com/x', 'private'],
    ['https://mixed.example.com/x', 'private'],
    ['https://meta.example.com/x', 'private'],
    ['https://loop6.example.com/x', 'private'],
    ['https://mapped.example.com/x', 'private'],
    ['https://nowhere.example.com/x', 'unresolved'],
  ])('%s → %s', async (url, reason) => {
    expect(await checkWebhookUrl(url, PORTS, TABLE)).toEqual({ ok: false, reason });
  });

  it('accepts public HTTPS hosts on an allowed port', async () => {
    for (const url of ['https://hooks.example.com/kawal?x=1', 'https://hooks.example.com:443/k', 'https://v6.example.com/k', 'https://93.184.215.14/k']) {
      expect((await checkWebhookUrl(url, PORTS, TABLE)).ok).toBe(true);
    }
  });
});

describe('connect-time guard', () => {
  const lookupOnce = (resolve: Resolver, host: string, all = false) =>
    new Promise<{ err: NodeJS.ErrnoException | null; address: unknown }>((done) => guardedLookup(resolve)(host, { all }, (err, address) => done({ err, address })));

  it('refuses a name that now resolves to a private address (rebinding)', async () => {
    const rebound = dns({ 'hooks.example.com': ['127.0.0.1'] });
    const { err } = await lookupOnce(rebound, 'hooks.example.com');
    expect(err?.code).toBe('EKAWALBLOCKED');
  });

  it('answers in the shape node asked for', async () => {
    expect((await lookupOnce(TABLE, 'hooks.example.com')).address).toBe('93.184.215.14');
    expect((await lookupOnce(TABLE, 'hooks.example.com', true)).address).toEqual([{ address: '93.184.215.14', family: 4 }]);
  });

  it('the HTTPS poster never connects to a rebound private address', async () => {
    const post = httpsPoster(dns({ 'hooks.example.com': ['127.0.0.1'] }));
    await expect(post('https://hooks.example.com/x', '{}', {}, 2000)).rejects.toMatchObject({ code: 'EKAWALBLOCKED' });
  });
});

describe('POST /v1/watch webhook checks', () => {
  it('refuses private and plain-HTTP webhooks with a translated reason', async () => {
    const config = loadConfig();
    const store = new WatchStore(':memory:');
    const app = buildApp({ config, watch: { store, dns: TABLE } });
    const address = '0x2d0aecc715e105bc223110387f73c35b04d3d2e6';
    for (const [webhook, lang] of [['https://inside.example.com/h', 'en'], ['http://hooks.example.com/h', 'ms'], ['https://localhost/h', 'en']] as const) {
      const res = await app.inject({ method: 'POST', url: `/v1/watch?lang=${lang}`, payload: { address, webhook } });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ error: 'invalid_webhook' });
      expect(res.json().message).not.toContain('watch.errors');
    }
    expect(store.count()).toBe(0);
    await app.close();
  });
});
