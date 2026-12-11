// Small fetch client for the Kawal REST API (/v1). Works in browsers, Node 18+ and workers; nothing
// here holds keys or state. Every call has a time limit so a caller is never left waiting.
import type { ApiAnswer, GuardedSwapQuote, GuardedSwapRequest, Preview, TokenReport, TxRequest } from './types.js';

export const DEFAULT_BASE_URL = 'https://kawal.sasateguh.com';
export const DEFAULT_TIMEOUT_MS = 15000;

export interface KawalOptions {
  /** API origin; defaults to the public Kawal service. */
  baseUrl?: string;
  /** Language for warning text ("en" or "ms"); the API falls back to English. */
  lang?: string;
  /** Per-request time limit in milliseconds (default 15000, above the 9.1 s p95 preview time measured on mainnet). */
  timeoutMs?: number;
  /** Custom fetch (tests, proxies); defaults to the global fetch. */
  fetch?: typeof fetch;
  headers?: Record<string, string>;
}

/** The API answered with an error status, or did not answer in time (`status` 0). */
export class KawalError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'KawalError';
  }
}

export interface Kawal {
  readonly baseUrl: string;
  simulate(tx: TxRequest, opts?: { assumeFunded?: boolean }): Promise<Preview>;
  checkToken(token: string): Promise<TokenReport>;
  approvals(owner: string): Promise<ApiAnswer>;
  lendHealth(owner: string): Promise<ApiAnswer>;
  quoteGuardedSwap(req: GuardedSwapRequest): Promise<GuardedSwapQuote>;
  status(): Promise<ApiAnswer>;
}

/** wei as the API wants it: a 0x quantity. Accepts bigint, number, decimal or hex string. */
export function toQuantity(v: bigint | string | number): string {
  const n = typeof v === 'bigint' ? v : BigInt(v);
  if (n < 0n) throw new RangeError('value must not be negative');
  return '0x' + n.toString(16);
}

/** Drops trailing slashes in linear time (a `/\/+$/` regex backtracks quadratically on a long run of slashes). */
export function stripTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === '/') end--;
  return url.slice(0, end);
}

export function createKawal(options: KawalOptions = {}): Kawal {
  const baseUrl = stripTrailingSlashes(options.baseUrl ?? DEFAULT_BASE_URL);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));

  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const url = new URL(baseUrl + path);
    if (options.lang) url.searchParams.set('lang', options.lang);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res: Response;
    try {
      res = await doFetch(url, {
        method,
        signal: ctrl.signal,
        headers: { accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...options.headers },
        body: body === undefined ? null : JSON.stringify(body),
      });
    } catch (err) {
      const timedOut = ctrl.signal.aborted;
      throw new KawalError(timedOut ? `no answer within ${timeoutMs} ms` : String((err as Error).message ?? err), 0, timedOut ? 'timeout' : 'network');
    } finally {
      clearTimeout(timer);
    }
    const json = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
    if (!res.ok) throw new KawalError(json?.message ?? `HTTP ${res.status}`, res.status, json?.error ?? 'http_error');
    return json as T;
  }

  const seg = (v: string) => encodeURIComponent(v.trim());

  return {
    baseUrl,
    simulate: (tx, opts = {}) =>
      call('POST', '/v1/simulate', {
        from: tx.from,
        to: tx.to ?? null,
        data: tx.data ?? '0x',
        ...(tx.value === undefined ? {} : { value: toQuantity(tx.value) }),
        ...(tx.gas === undefined ? {} : { gas: toQuantity(tx.gas) }),
        ...(opts.assumeFunded === undefined ? {} : { assumeFunded: opts.assumeFunded }),
      }),
    checkToken: (token) => call('GET', `/v1/token/${seg(token)}`),
    approvals: (owner) => call('GET', `/v1/approvals/${seg(owner)}`),
    lendHealth: (owner) => call('GET', `/v1/lend/${seg(owner)}`),
    quoteGuardedSwap: (req) => call('POST', '/v1/swap/quote', { from: req.from, tokenOut: req.tokenOut, amountIn: BigInt(req.amountIn).toString() }),
    status: () => call('GET', '/v1/status'),
  };
}
