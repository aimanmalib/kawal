// Pay per call (decision 0075): a request that carries, in `limits.perCall.header`, the hash of a QIE Stable Coin transfer
// of at least `priceBaseUnits` to the plans treasury passes every per-IP limit once. The transfer is read from QIE mainnet
// (successful, recent, to the treasury); each transfer pays for one call, kept in paid-calls.sqlite so it is never
// counted twice. Kawal signs nothing: the caller (a person, a dApp or an AI agent) sends the transfer with its own wallet.
import { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.js';
import type { Chain } from '../engine/chain.js';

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

  /** true the first time a transfer is used; false when it already paid for a call. */
  claim(hash: string, payer: string, amount: bigint, at: number): boolean {
    const r = this.db.prepare('INSERT OR IGNORE INTO paid_calls (hash, payer, amount, at) VALUES (?, ?, ?, ?)').run(hash.toLowerCase(), payer, amount.toString(), at);
    return Number(r.changes) === 1;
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
  app.addHook('onRequest', async (req, reply) => {
    const raw = req.headers[info.header];
    if (raw === undefined || PASSES_HEADER_ON.has(req.routeOptions.url ?? '')) return;
    const hash = typeof raw === 'string' ? raw.trim() : '';
    const r = await checkPayment(deps.chain, hash, terms);
    const fail = (reason: PaymentFailure) => {
      reply.code(402).send({ error: 'payment_invalid', reason, message: req.t(`errors.payment.${reason}`, { header: info.header }), payment: info });
      return reply;
    };
    if (!r.ok) return fail(r.reason);
    if (!deps.store.claim(hash, r.payer, r.amount, now())) return fail('used');
    // One paid call: this request passes every per-IP limit.
    req.limitsTimes = 1_000_000;
    reply.header('x-kawal-paid', hash.toLowerCase());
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
