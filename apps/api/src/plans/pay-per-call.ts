// Pay per call (decision 0075): a request that carries, in `limits.perCall.header`, the hash of a QIE Stable Coin transfer
// of at least `priceBaseUnits` to the plans treasury passes every per-IP limit once. The transfer is read from QIE mainnet
// (successful, recent, to the treasury); each transfer pays for one call, kept in paid-calls.sqlite so it is never
// counted twice. Kawal signs nothing: the caller (a person, a dApp or an AI agent) sends the transfer with its own wallet.
// Decision 0077: the transfer is held while its call runs and released again when the call fails (status 400 or above),
// and the headers per IP that are read from the chain and refused are capped.
import { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Config } from '../config.js';
import type { Chain } from '../engine/chain.js';
import { RateLimiter } from '../http/rate-limit.js';

/** keccak256("Transfer(address,address,uint256)") */
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const HASH = /^0x[0-9a-fA-F]{64}$/;

export type PaymentFailure = 'format' | 'pending' | 'failed' | 'noTransfer' | 'tooSmall' | 'tooOld' | 'used';

export class PaidCallStore {
  private readonly db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec('CREATE TABLE IF NOT EXISTS paid_calls (hash TEXT PRIMARY KEY, payer TEXT NOT NULL, amount TEXT NOT NULL, at INTEGER NOT NULL)');
  }

  /** true the first time a transfer is used; false when it already paid for a call (or is paying for one now). */
  claim(hash: string, payer: string, amount: bigint, at: number): boolean {
    const r = this.db.prepare('INSERT OR IGNORE INTO paid_calls (hash, payer, amount, at) VALUES (?, ?, ?, ?)').run(hash.toLowerCase(), payer, amount.toString(), at);
    return Number(r.changes) === 1;
  }

  /** Whether a transfer already paid for a call, read without touching the chain. */
  used(hash: string): boolean {
    return this.db.prepare('SELECT 1 FROM paid_calls WHERE hash = ?').get(hash.toLowerCase()) !== undefined;
  }

  /** Makes a claimed transfer usable again: the call it paid for did not succeed. */
  release(hash: string): void {
    this.db.prepare('DELETE FROM paid_calls WHERE hash = ?').run(hash.toLowerCase());
  }
}

export interface PaymentTerms {
  token: string;
  payTo: string;
  minAmount: bigint;
  maxAgeBlocks: number;
}

interface Receipt {
  status: string;
  blockNumber: string;
  logs: { address: string; topics: string[]; data: string }[];
}

const word = (a: string) => '0x' + a.toLowerCase().replace(/^0x/, '').padStart(64, '0');

/** Reads one transaction from the chain and says whether it pays for a call under these terms. */
export async function checkPayment(chain: Chain, hash: string, terms: PaymentTerms): Promise<{ ok: true; payer: string; amount: bigint } | { ok: false; reason: PaymentFailure }> {
  if (!HASH.test(hash)) return { ok: false, reason: 'format' };
  const receipt = await chain.call<Receipt | null>('eth_getTransactionReceipt', [hash]);
  if (!receipt) return { ok: false, reason: 'pending' };
  if (receipt.status !== '0x1') return { ok: false, reason: 'failed' };
  const latest = Number(BigInt(await chain.call<string>('eth_blockNumber', [])));
  if (latest - Number(BigInt(receipt.blockNumber)) > terms.maxAgeBlocks) return { ok: false, reason: 'tooOld' };
  const transfers = receipt.logs.filter(
    (l) => l.address.toLowerCase() === terms.token.toLowerCase() && l.topics[0] === TRANSFER && l.topics[2]?.toLowerCase() === word(terms.payTo),
  );
  if (transfers.length === 0) return { ok: false, reason: 'noTransfer' };
  const amount = transfers.reduce((sum, l) => sum + BigInt(l.data), 0n);
  if (amount < terms.minAmount) return { ok: false, reason: 'tooSmall' };
  const payer = '0x' + transfers[0]!.topics[1]!.slice(-40);
  return { ok: true, payer, amount };
}

export interface PayDeps {
  chain: Chain;
  store: PaidCallStore;
  now?: () => number;
}

/** How to pay for a call, as rate-limited answers and the docs give it. */
export function paymentInfo(config: Config) {
  const p = config.limits.perCall;
  const token = config.mainnet.tokens.qusdc!;
  return {
    header: p.header,
    chainId: config.mainnet.chainId,
    token: token.address,
    symbol: token.symbol,
    decimals: token.decimals,
    amount: p.priceBaseUnits,
    payTo: config.mainnet.kawal.plansTreasury,
    maxAgeBlocks: p.maxAgeBlocks,
  };
}

/** Routes whose own request never pays: /mcp passes the header on to the route each tool call reaches, so a transfer pays
 * for one tool call there, and an initialize or tools/list request that carries the header does not use it up. */
const PASSES_HEADER_ON = new Set(['/mcp']);

export function registerPayHeader(app: FastifyInstance, deps: PayDeps, config: Config): void {
  const info = paymentInfo(config);
  const terms: PaymentTerms = { token: info.token, payTo: info.payTo!, minAmount: BigInt(info.amount), maxAgeBlocks: info.maxAgeBlocks };
  const now = deps.now ?? Date.now;
  // Every refused header cost a chain read; a caller sending made-up hashes is stopped after this many a minute.
  const refused = new RateLimiter(config.limits.perCall.refusedPerMinutePerIp, 60_000, config.limits.rateLimit.maxTrackedIps, now);
  // The transfer each request holds while its call runs.
  const held = new WeakMap<FastifyRequest, string>();
  app.addHook('onRequest', async (req, reply) => {
    const raw = req.headers[info.header];
    if (raw === undefined || PASSES_HEADER_ON.has(req.routeOptions.url ?? '')) return;
    const hash = typeof raw === 'string' ? raw.trim() : '';
    const fail = (reason: PaymentFailure) => {
      reply.code(402).send({ error: 'payment_invalid', reason, message: req.t(`errors.payment.${reason}`, { header: info.header }), payment: info });
      return reply;
    };
    if (!HASH.test(hash)) return fail('format');
    if (deps.store.used(hash)) return fail('used');
    // Counted before the chain read (so parallel requests cannot pass together) and given back when the transfer pays.
    const wait = refused.take(req.clientIp);
    if (wait > 0) {
      reply.code(429).header('retry-after', String(wait)).send({ error: 'payment_limited', message: req.t('errors.payment.limited', { seconds: wait }), payment: info });
      return reply;
    }
    const r = await checkPayment(deps.chain, hash, terms);
    if (!r.ok) return fail(r.reason);
    refused.refund(req.clientIp);
    if (!deps.store.claim(hash, r.payer, r.amount, now())) return fail('used');
    held.set(req, hash.toLowerCase());
    // One paid call: this request passes every per-IP limit.
    req.limitsTimes = 1_000_000;
  });
  app.addHook('onSend', async (req, reply, payload) => {
    const hash = held.get(req);
    if (hash === undefined) return payload;
    held.delete(req);
    // A call that did not succeed has not been paid for: the transfer can pay for the next one.
    if (reply.statusCode >= 400) deps.store.release(hash);
    else reply.header('x-kawal-paid', hash);
    return payload;
  });
  // A rate-limited answer says how to pay for the next call.
  app.addHook('onSend', async (_req, reply, payload) => {
    if (reply.statusCode !== 429 || typeof payload !== 'string') return payload;
    try {
      const body = JSON.parse(payload) as Record<string, unknown>;
      if (body.error !== 'rate_limited') return payload;
      return JSON.stringify({ ...body, payment: info });
    } catch {
      return payload;
    }
  });
}
