import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../../../scripts/check-i18n.mjs', import.meta.url));
const temps: string[] = [];

function check(files: Record<string, unknown>): { ok: boolean; output: string } {
  const dir = mkdtempSync(join(tmpdir(), 'kawal-i18n-'));
  temps.push(dir);
  for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), JSON.stringify(data));
  try {
    return { ok: true, output: execFileSync(process.execPath, [script, dir], { encoding: 'utf8', stdio: 'pipe' }) };
  } catch (err) {
    return { ok: false, output: String((err as { stderr?: string }).stderr) };
  }
}

afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('scripts/check-i18n.mjs', () => {
  it('passes the repository language files', () => {
    expect(() => execFileSync(process.execPath, [script], { stdio: 'pipe' })).not.toThrow();
  });

  it('passes matching files', () => {
    expect(check({ 'en.json': { a: { b: 'x {n}' } }, 'ms.json': { a: { b: 'y {n}' } } }).ok).toBe(true);
  });

  it('fails on a key missing from one language', () => {
    const r = check({ 'en.json': { a: 'x', b: 'y' }, 'ms.json': { a: 'x' } });
    expect(r.ok).toBe(false);
    expect(r.output).toContain('ms.json: missing "b"');
  });

  it('fails on empty text and mismatched placeholders', () => {
    const r = check({ 'en.json': { a: 'x {n}', b: 'ok' }, 'ms.json': { a: 'x {m}', b: ' ' } });
    expect(r.ok).toBe(false);
    expect(r.output).toContain('placeholders differ');
    expect(r.output).toContain('"b" is empty');
  });

  it('fails without English', () => {
    expect(check({ 'ms.json': { a: 'x' }, 'id.json': { a: 'y' } }).ok).toBe(false);
  });
});
