import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addresses, explorerUrl, kawalRouterAbi, lendComptrollerAbi, qieMainnet } from '../src/registry/index.js';

const root = new URL('../../../', import.meta.url);
const mainnet = JSON.parse(readFileSync(new URL('config/mainnet.json', root), 'utf8'));

describe('kawal-sdk/registry', () => {
  it('matches config/mainnet.json', () => {
    expect(qieMainnet.id).toBe(mainnet.chainId);
    expect(qieMainnet.rpcUrls.default.http).toEqual(mainnet.rpc);
    expect(addresses.tokens).toEqual(mainnet.tokens);
    expect(addresses.qiedex.router).toBe(mainnet.qiedex.router);
    expect(addresses.oracle.feeds).toEqual(mainnet.oracle.feeds);
    expect(addresses.lend.comptroller).toBe(mainnet.lend.comptroller);
    expect(addresses.kawal.router).toBe(mainnet.kawal.router);
    expect(addresses.kawal.attester).toBe(mainnet.attesters.kawal);
  });

  it('carries the Kawal router ABI with its custom errors', () => {
    const errors = kawalRouterAbi.filter((x) => x.type === 'error').map((x) => x.name);
    expect(errors).toEqual(expect.arrayContaining(['MinOut', 'TaxTooHigh', 'OracleDeviation', 'SellProbeFailed']));
    expect(lendComptrollerAbi.map((x) => x.name)).toContain('getAccountLiquidity');
    expect(explorerUrl('tx', '0xabc')).toBe(`${mainnet.explorer.url}/tx/0xabc`);
  });

  // contracts/out exists after `forge build`. The gate builds it first and sets KAWAL_GATE=1, so there a missing build
  // fails this test instead of skipping it; a bare `pnpm test` without a build checks only the addresses.
  const compiled = existsSync(new URL('contracts/out/KawalRouter.sol/KawalRouter.json', root));
  it.skipIf(!compiled && process.env.KAWAL_GATE !== '1')('is regenerated from the current config and contracts', () => {
    expect(() => execFileSync(process.execPath, ['scripts/gen-registry.mjs', '--check'], { cwd: new URL('..', import.meta.url), stdio: 'pipe' })).not.toThrow();
  });
});

describe('install instructions', () => {
  it('name the tarball of the current package version', () => {
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    for (const doc of ['../README.md', '../../../examples/README.md']) {
      expect(readFileSync(new URL(doc, import.meta.url), 'utf8')).toContain(`/sdk/kawal-sdk-${version}.tgz`);
    }
  });
});
