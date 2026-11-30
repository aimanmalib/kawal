// Offline: scripts/check-claims.mjs reads every expected value from the repo's own files (no network in this test).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '../../..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');
const scriptPath = join(root, 'scripts/check-claims.mjs'); // a plain .mjs file, so it is imported by path
const { readClaims, section, wordNumber, parseMcpBody, txHashes } = await import(scriptPath);

const files = () => ({
  mainnet: read('config/mainnet.json'),
  measureConfig: read('config/measure.json'),
  readme: read('README.md'),
  measured: read('docs/MEASURED.md'),
  oracleLib: read('scripts/lib/oracle-evidence.ts'),
});

describe('check-claims parsing', () => {
  it('reads the contracts, transactions and expected numbers from the repo files', () => {
    const config = JSON.parse(read('config/mainnet.json'));
    const c = readClaims(files());
    expect(c.contracts.map((x: { name: string; address: string }) => x.address)).toEqual([
      config.kawal.router,
      config.kawal.attest,
      config.kawal.lens,
      config.kawal.plans,
    ]);
    expect(c.rpc).toEqual(config.rpc);
    expect(c.refused).toHaveLength(2);
    expect(c.refused).toContain(config.kawal.evidence.rejected);
    expect(c.guarded).toBe(config.kawal.evidence.guarded);
    expect(c.routerBlock).toBe(config.kawal.routerBlock);
    expect(c.topic).toMatch(/^0x[0-9a-f]{64}$/);
    for (const n of [c.swapsThrough, c.swapsNow, c.mcpTools, c.testsBadge, c.testsMeasured]) expect(n).toBeGreaterThan(0);
    expect(c.site).toMatch(/^https:\/\//);
  });

  it('fails loudly when the README no longer names a refused buy', () => {
    const f = files();
    const [first] = readClaims(f).refused;
    expect(() => readClaims({ ...f, readme: f.readme.split(first).join('0x' + '0'.repeat(64)) })).toThrow(/does not name/);
  });

  it('cuts a section at the next heading, counts words and finds hashes', () => {
    const md = '# T\n\n## A\none 0x' + 'a'.repeat(64) + '\n## B\ntwo\n';
    expect(section(md, 'A')).toBe('## A\none 0x' + 'a'.repeat(64));
    expect(section(md, 'C')).toBe('');
    expect(txHashes(section(md, 'A'))).toEqual(['0x' + 'a'.repeat(64)]);
    expect(wordNumber('nine')).toBe(9);
    expect(wordNumber('12')).toBe(12);
    expect(wordNumber('many')).toBeNaN();
  });

  it('reads an MCP answer sent as JSON or as server-sent events', () => {
    const msg = { jsonrpc: '2.0', id: 1, result: { tools: [{ name: 'a' }, { name: 'b' }] } };
    expect(parseMcpBody(JSON.stringify(msg), 'application/json').result.tools).toHaveLength(2);
    const sse = `event: message\ndata: ${JSON.stringify(msg)}\n\n`;
    expect(parseMcpBody(sse, 'text/event-stream').result.tools).toHaveLength(2);
    expect(parseMcpBody('event: message\n\n', 'text/event-stream')).toBeNull();
  });
});
