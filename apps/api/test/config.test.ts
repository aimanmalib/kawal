import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ConfigError, defaultConfigDir, loadConfig } from '../src/config.js';

const repoConfig = defaultConfigDir({});
const temps: string[] = [];

function copyConfig(edit: (dir: string) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'kawal-config-'));
  temps.push(dir);
  cpSync(repoConfig, dir, { recursive: true });
  edit(dir);
  return dir;
}
function editJson(file: string, change: (data: Record<string, unknown>) => void) {
  const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  change(data);
  writeFileSync(file, JSON.stringify(data));
}

afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('loadConfig', () => {
  it('loads the repository config with the shapes the engine relies on', () => {
    const c = loadConfig(repoConfig);
    expect(c.mainnet.chainId).toBe(1990);
    expect(c.mainnet.hardfork).toBe('shanghai');
    expect(c.mainnet.rpc.length).toBeGreaterThan(0);
    expect(c.limits.pool.hardfork).toBe(c.mainnet.hardfork);
    expect(['127.0.0.1', '::1']).toContain(c.limits.pool.host);
    expect(Object.keys(c.i18n)).toEqual(expect.arrayContaining(['en', 'ms']));
  });

  it('requires the CSP to let the browser reach the first public RPC, which the token page reads on chain', () => {
    const c = loadConfig(repoConfig);
    const connect = /connect-src([^;]*)/.exec(c.limits.web.contentSecurityPolicy)?.[1] ?? '';
    expect(connect.trim().split(/\s+/)).toContain(new URL(c.mainnet.rpc[0]!).origin);
    const dir = copyConfig((d) =>
      editJson(join(d, 'mainnet.json'), (m) => (m.rpc = ['https://rpc.example', ...(m.rpc as string[])])),
    );
    expect(() => loadConfig(dir)).toThrow(/connect-src must allow https:\/\/rpc\.example/);
  });

  it('honours KAWAL_CONFIG_DIR', () => {
    expect(defaultConfigDir({ KAWAL_CONFIG_DIR: '/srv/kawal/config' })).toBe('/srv/kawal/config');
  });

  it('rejects a malformed address with the path of the bad value', () => {
    const dir = copyConfig((d) =>
      editJson(join(d, 'mainnet.json'), (m) => ((m.qiedex as Record<string, unknown>).router = '0x1234')),
    );
    expect(() => loadConfig(dir)).toThrow(/qiedex\.router/);
  });

  it('rejects a non-loopback anvil host so fork methods stay private', () => {
    const dir = copyConfig((d) =>
      editJson(join(d, 'limits.json'), (l) => ((l.pool as Record<string, unknown>).host = '0.0.0.0')),
    );
    expect(() => loadConfig(dir)).toThrow(ConfigError);
  });

  it('rejects plain-http upstream RPC URLs', () => {
    const dir = copyConfig((d) => editJson(join(d, 'mainnet.json'), (m) => (m.rpc = ['http://rpc.example'])));
    expect(() => loadConfig(dir)).toThrow(/rpc\.0/);
    const lan = copyConfig((d) => editJson(join(d, 'mainnet.json'), (m) => (m.rpc = ['http://10.0.0.5:8545'])));
    expect(() => loadConfig(lan)).toThrow(/rpc\.0/);
  });

  it('accepts a loopback http RPC (a local fork for end-to-end runs)', () => {
    const dir = copyConfig((d) => editJson(join(d, 'mainnet.json'), (m) => (m.rpc = ['http://127.0.0.1:18700'])));
    expect(loadConfig(dir).mainnet.rpc).toEqual(['http://127.0.0.1:18700']);
  });

  it('rejects a stable token key that is not in tokens', () => {
    const dir = copyConfig((d) => editJson(join(d, 'mainnet.json'), (m) => (m.stables = ['nope'])));
    expect(() => loadConfig(dir)).toThrow(/unknown token key "nope"/);
  });

  it('share.json needs an https origin without a path and one card per language', () => {
    type Share = { origin: string; ogLocale: Record<string, string>; image: { paths: Record<string, string> } };
    const share = (edit: (s: Share) => void) => copyConfig((d) => editJson(join(d, 'share.json'), (s) => edit(s as unknown as Share)));
    expect(() => loadConfig(share((s) => (s.origin = 'http://example.com')))).toThrow(/share\.json: origin/);
    expect(() => loadConfig(share((s) => (s.origin = 'https://example.com/')))).toThrow(/share\.json: origin/);
    expect(() => loadConfig(share((s) => delete s.image.paths.ms))).toThrow(/image\.paths: needs exactly one entry per language/);
    expect(() => loadConfig(share((s) => (s.ogLocale.xx = 'xx_XX')))).toThrow(/ogLocale: needs exactly one entry per language/);
    expect(() => loadConfig(share((s) => (s.image.paths.en = 'https://example.com/og.png')))).toThrow(/image\.paths\.en/);
    const c = loadConfig(repoConfig);
    expect(Object.keys(c.share.image.paths).sort()).toEqual(Object.keys(c.i18n).sort());
  });

  it('loads the planned prices and takes the payment contract as optional', () => {
    const c = loadConfig(repoConfig);
    const file = JSON.parse(readFileSync(join(repoConfig, 'pricing.json'), 'utf8')) as { plans: { id: string }[] };
    expect(c.pricing.plans.map((p) => p.id)).toEqual(file.plans.map((p) => p.id));
    const kawal = (d: string, change: (k: Record<string, unknown>) => void) => editJson(join(d, 'mainnet.json'), (m) => change(m.kawal as Record<string, unknown>));
    expect(loadConfig(copyConfig((d) => kawal(d, (k) => delete k.plans))).mainnet.kawal.plans).toBeNull();
    const contract = '0x' + 'ab'.repeat(20);
    expect(loadConfig(copyConfig((d) => kawal(d, (k) => (k.plans = contract)))).mainnet.kawal.plans).toBe(contract);
    expect(() => loadConfig(copyConfig((d) => kawal(d, (k) => (k.plans = '0x12'))))).toThrow(/kawal\.plans/);
    expect(() => loadConfig(copyConfig((d) => editJson(join(d, 'pricing.json'), (p) => (p.plans = []))))).toThrow(/pricing\.json: plans/);
  });

  it('rejects invalid JSON and empty messages', () => {
    const broken = copyConfig((d) => writeFileSync(join(d, 'limits.json'), '{'));
    expect(() => loadConfig(broken)).toThrow(/limits\.json/);
    const empty = copyConfig((d) => editJson(join(d, 'i18n', 'ms.json'), (m) => (m.app = { name: '' })));
    expect(() => loadConfig(empty)).toThrow(/ms\.json/);
  });

  it('rules.json must hold exactly R01–R16 with valid levels, and every rule needs English text', () => {
    const rule = (d: string, change: (r: Record<string, unknown>) => void) =>
      editJson(join(d, 'rules.json'), (j) => change(j.rules as Record<string, unknown>));
    expect(() => loadConfig(copyConfig((d) => rule(d, (r) => delete r.R16)))).toThrow(/rules\.R16/);
    expect(() => loadConfig(copyConfig((d) => rule(d, (r) => (r.R17 = { level: 'info' }))))).toThrow(/R17/);
    expect(() => loadConfig(copyConfig((d) => rule(d, (r) => (r.R02 = { level: 'severe' }))))).toThrow(/rules\.R02\.level/);
    expect(() =>
      loadConfig(copyConfig((d) => editJson(join(d, 'i18n', 'en.json'), (m) => delete (m.rules as Record<string, unknown>).R05))),
    ).toThrow(/rules\.R05\.title/);
  });
});
