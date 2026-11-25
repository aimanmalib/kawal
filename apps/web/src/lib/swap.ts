// Browser-side helpers for /swap: reading the QIE amount typed, and reading what KawalRouter delivered from
// the receipt. No library: the router's only event, GuardedSwap, has three indexed topics and a fixed layout.
import type { ApiQuote } from './api';
import { formatUnits, shortAddress, signed } from './format';

/** Decimal QIE ("1.5") to wei; null when it is not a plain positive number with at most 18 decimals. */
export function parseQie(text: string): bigint | null {
  const m = /^\s*(\d{1,12})(?:\.(\d{1,18}))?\s*$/.exec(text);
  if (!m) return null;
  const wei = BigInt(m[1]!) * 10n ** 18n + BigInt((m[2] ?? '').padEnd(18, '0') || '0');
  return wei > 0n ? wei : null;
}

export interface ReceiptLike {
  status: string;
  logs: { address: string; topics: string[]; data: string }[];
}

/**
 * `delivered` from the router's GuardedSwap log: the log from `router` with 4 topics (signature + user,
 * tokenIn, tokenOut). Data words: to, amountIn, delivered, buyTaxBps, sellTaxBps, oracleDevBps, probeBps.
 */
export function deliveredFromReceipt(r: ReceiptLike, router: string): bigint | null {
  const log = r.logs.find((l) => l.address.toLowerCase() === router.toLowerCase() && l.topics.length === 4);
  if (!log || log.data.length < 2 + 64 * 3) return null;
  return BigInt('0x' + log.data.slice(2 + 64 * 2, 2 + 64 * 3));
}

/** Blocks between the quote and now beyond which it must be refreshed before signing (rule R16). */
export function quoteIsStale(quoteBlock: number, currentBlock: number, staleAfterBlocks: number): number | null {
  const behind = currentBlock - quoteBlock;
  return behind > staleAfterBlocks ? behind : null;
}

/** A token amount for display: decimals and symbol when known; otherwise the raw integer, labelled as base units
 *  so it is never read as whole tokens (a custom address whose buy was refused has no decimals to go by). */
export function tokenAmount(raw: string | bigint, token: { symbol: string; decimals: number } | null, baseUnits: string, sign = false): string {
  if (!token) return (sign && BigInt(raw) > 0n ? '+' : '') + String(raw) + ' ' + baseUnits;
  return (sign ? signed(String(raw), token.decimals) : formatUnits(raw, token.decimals)) + ' ' + token.symbol;
}

/**
 * Symbol and decimals to show a quote's amounts in: a listed token first, then what the preview read, then the
 * token's own `symbol()`/`decimals()` answer (a refused buy has no preview reading). Null = decimals unknown.
 */
export function tokenMeta(listed: { address: string; symbol: string; decimals: number }[], q: Pick<ApiQuote, 'preview' | 'token'>, address: string): { symbol: string; decimals: number } | null {
  const a = address.toLowerCase();
  const hit = listed.find((x) => x.address.toLowerCase() === a);
  if (hit) return { symbol: hit.symbol, decimals: hit.decimals };
  const seen = q.preview.tokens.find((x) => x.token.toLowerCase() === a);
  if (seen && seen.symbol && seen.decimals !== null) return { symbol: seen.symbol, decimals: seen.decimals };
  const own = q.token;
  return own && own.decimals !== null ? { symbol: own.symbol ?? shortAddress(address), decimals: own.decimals } : null;
}
