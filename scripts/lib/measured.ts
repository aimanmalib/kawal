// Shared by scripts/measure-*.ts: replaces (or appends) one marked section of docs/MEASURED.md, and the small
// helpers every measurement needs. Each section sits between `<!-- <id>:start -->` and `<!-- <id>:end -->`.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const measuredPath = join(root, 'docs', 'MEASURED.md');
const HEADER = '# Measured\n\nEvery public number about Kawal comes from this file. Each section is written by the script it names.\n';

/** Pure: the file text with section `id` replaced by `lines` (appended when absent). */
export function withSection(current: string, id: string, lines: string[]): string {
  const start = `<!-- ${id}:start -->`;
  const end = `<!-- ${id}:end -->`;
  const section = [start, ...lines, end].join('\n');
  const re = new RegExp(`${start}[\\s\\S]*?${end}`);
  return re.test(current) ? current.replace(re, () => section) : `${current.trimEnd()}\n\n${section}\n`;
}

export function writeSection(id: string, lines: string[]): void {
  const current = existsSync(measuredPath) ? readFileSync(measuredPath, 'utf8') : HEADER;
  writeFileSync(measuredPath, withSection(current, id, lines));
}

/** "YYYY-MM-DD HH:MM" in UTC. */
export const utcMinute = (d = new Date()): string => d.toISOString().slice(0, 16).replace('T', ' ');

export function readJson<T>(...parts: string[]): T {
  return JSON.parse(readFileSync(join(root, ...parts), 'utf8')) as T;
}

/** Nearest-rank percentile of `values` (0 < p ≤ 100); NaN for an empty list. */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length))) - 1]!;
}

export async function rpc<T>(url: string, method: string, params: unknown[], timeoutMs: number): Promise<{ result?: T; error?: { code?: number; message?: string } }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) return { error: { message: `HTTP ${res.status}` } };
  return (await res.json()) as { result?: T; error?: { code?: number; message?: string } };
}

export interface UptimeSummary {
  checks: number;
  up: number;
  firstAt: number | null;
  lastAt: number | null;
  /** Checks expected at one per interval from the first to the last; more than `checks` means the check itself did not run. */
  expected: number;
  pct: number;
}

/** Reads deploy/uptime.sh log lines ("<epoch> <up|down>"); other lines are ignored. */
export function uptimeSummary(lines: string[], intervalMinutes: number): UptimeSummary {
  const rows = lines.flatMap((l) => {
    const m = /^(\d+) (up|down)$/.exec(l.trim());
    return m ? [{ at: Number(m[1]), up: m[2] === 'up' }] : [];
  });
  const up = rows.filter((r) => r.up).length;
  const ats = rows.map((r) => r.at);
  const firstAt = rows.length ? Math.min(...ats) : null;
  const lastAt = rows.length ? Math.max(...ats) : null;
  const expected = firstAt === null || lastAt === null ? 0 : Math.floor((lastAt - firstAt) / (intervalMinutes * 60)) + 1;
  return { checks: rows.length, up, firstAt, lastAt, expected, pct: rows.length ? (100 * up) / rows.length : Number.NaN };
}

/** Text from the chain or an API, made safe for one Markdown table cell (no markup, no pipes, bounded length). */
export const cell = (text: string | null | undefined, max = 24): string => {
  const plain = (text ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, max);
  return plain || 'n/a';
};

/** Seconds with one decimal, from milliseconds. */
export const seconds = (ms: number): string => (Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)} s` : 'n/a');
