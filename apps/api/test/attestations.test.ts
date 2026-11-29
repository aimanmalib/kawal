// The attester wallet's verdicts on KawalAttest (J7): Attested events read in spans from the deploy block,
// the latest per token kept, only new blocks on the next read, and /v1/token + /v1/tokens showing them.
import { encodeAbiParameters, encodeEventTopics, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { PoolLike } from '../src/engine/service.js';
import { AttestationIndex, attestedAbi } from '../src/token/attestations.js';
import { config, replayTokenService } from './token-replay.js';

const ATTEST = '0x00000000000000000000000000000000000a7e57';
const ATTESTER = '0x0000000000000000000000000000000000000a11';
const TOKEN_A = '0x000000000000000000000000000000000000000a';
const TOKEN_B = '0x000000000000000000000000000000000000000b';
const hash = (n: number) => ('0x' + n.toString(16).padStart(64, '0')) as Hex;
const txOf = (n: number) => ('0x' + 'f'.repeat(56) + n.toString(16).padStart(8, '0')) as Hex;

interface Event {
  block: number;
  tx: number;
  index: number;
  subject: string;
  verdict: number;
  reportBlock: number;
  attester?: string;
}

function log(e: Event) {
  return {
    address: ATTEST,
    topics: encodeEventTopics({ abi: attestedAbi, eventName: 'Attested', args: { attester: (e.attester ?? ATTESTER) as Hex, subject: e.subject as Hex } }),
    data: encodeAbiParameters([{ type: 'uint8' }, { type: 'bytes32' }, { type: 'uint64' }], [e.verdict, hash(e.reportBlock), BigInt(e.reportBlock)]),
    blockNumber: '0x' + e.block.toString(16),
    transactionHash: txOf(e.tx),
    logIndex: '0x' + e.index.toString(16),
  };
}

/** A chain answering eth_blockNumber and eth_getLogs (address + topics filter, block span) from `events`. */
function fakeChain(events: Event[], head: { n: number }, o: { fail?: () => boolean } = {}) {
  const spans: [number, number][] = [];
  const chain = {
    call: async <T,>(method: string, params: unknown[]): Promise<T> => {
      if (o.fail?.()) throw new Error('HTTP 429');
      if (method === 'eth_blockNumber') return ('0x' + head.n.toString(16)) as T;
      const f = params[0] as { address: string; fromBlock: string; toBlock: string; topics: Hex[] };
      const from = parseInt(f.fromBlock, 16);
      const to = parseInt(f.toBlock, 16);
      spans.push([from, to]);
      // Newest first, so the reader has to order them itself.
      return events
        .filter((e) => e.block >= from && e.block <= to && f.address === ATTEST)
        .map(log)
        .filter((l) => l.topics[1] === f.topics[1])
        .reverse() as T;
    },
  };
  return { chain, spans };
}

const index = (chain: ReturnType<typeof fakeChain>['chain'], o: { now?: () => number; fromBlock?: number | null } = {}) =>
  new AttestationIndex({
    chain,
    attest: ATTEST,
    attester: ATTESTER,
    fromBlock: o.fromBlock === undefined ? 100 : o.fromBlock,
    chunkBlocks: 50,
    refreshMs: 60_000,
    retryMs: 15_000,
    now: o.now,
  });

describe('AttestationIndex', () => {
  const events: Event[] = [
    { block: 120, tx: 1, index: 0, subject: TOKEN_A, verdict: 3, reportBlock: 118 },
    { block: 121, tx: 2, index: 0, subject: TOKEN_B, verdict: 2, reportBlock: 119 },
    // Another wallet's attestation of the same token is not Kawal's.
    { block: 160, tx: 3, index: 0, subject: TOKEN_A, verdict: 1, reportBlock: 159, attester: '0x0000000000000000000000000000000000000bad' },
    { block: 230, tx: 4, index: 0, subject: TOKEN_A, verdict: 2, reportBlock: 228 },
  ];

  it('reads from the deploy block in spans and keeps the latest attestation of each token', async () => {
    const head = { n: 240 };
    const { chain, spans } = fakeChain(events, head);
    const ix = index(chain);
    await ix.refresh();
    expect(spans).toEqual([
      [100, 149],
      [150, 199],
      [200, 240],
    ]);
    expect(ix.latest(TOKEN_A.toUpperCase().replace('0X', '0x'))).toEqual({ verdict: 2, reportBlock: 228, reportHash: hash(228), block: 230, tx: txOf(4) });
    expect(ix.latest(TOKEN_B)?.verdict).toBe(2);
    expect(ix.summary()).toEqual({ count: 3, batches: 3, tokens: 2, last: { block: 230, tx: txOf(4) }, toBlock: 240 });
  });

  it('reads only the new blocks the next time', async () => {
    const head = { n: 240 };
    const { chain, spans } = fakeChain(events, head);
    const ix = index(chain);
    await ix.refresh();
    head.n = 260;
    spans.length = 0;
    await ix.refresh();
    expect(spans).toEqual([[241, 260]]);
    expect(ix.summary()?.count).toBe(3);
  });

  it('orders the logs of one span by block and log index, so the last one wins', async () => {
    const same: Event[] = [
      { block: 110, tx: 1, index: 0, subject: TOKEN_A, verdict: 3, reportBlock: 108 },
      { block: 110, tx: 1, index: 1, subject: TOKEN_A, verdict: 1, reportBlock: 109 },
    ];
    const ix = index(fakeChain(same, { n: 120 }).chain);
    await ix.refresh();
    expect(ix.latest(TOKEN_A)?.verdict).toBe(1);
    expect(ix.summary()?.batches).toBe(1);
  });

  it('never makes a reader wait: a stale read starts in the background and a failing RPC keeps what was read', async () => {
    let t = 0;
    let failing = false;
    const head = { n: 240 };
    const { chain, spans } = fakeChain(events, head, { fail: () => failing });
    const ix = index(chain, { now: () => t });
    expect(ix.latest(TOKEN_A)).toBeNull(); // first read started, nothing yet
    await ix.refresh();
    expect(ix.latest(TOKEN_A)?.block).toBe(230);
    const before = spans.length;
    t = 30_000;
    ix.latest(TOKEN_A);
    expect(spans.length).toBe(before); // still fresh: no read
    failing = true;
    t = 61_000;
    expect(ix.latest(TOKEN_A)?.block).toBe(230);
    await new Promise((r) => setTimeout(r, 0));
    expect(ix.summary()?.count).toBe(3);
  });

  it('shows nothing until the first read reaches the head, so a read that stops half way never shows an older verdict', async () => {
    let t = 0;
    let calls = 0;
    // The fourth call fails: the spans with blocks 120 to 160 were read, the one with block 230 was not.
    const { chain } = fakeChain(events, { n: 240 }, { fail: () => ++calls === 4 });
    const ix = index(chain, { now: () => t });
    await expect(ix.refresh()).rejects.toThrow('HTTP 429');
    expect(ix.latest(TOKEN_A)).toBeNull(); // the verdict of block 120 is not shown as the latest
    expect(ix.summary()).toBeNull();
    t = 10_000;
    ix.latest(TOKEN_A);
    await new Promise((r) => setTimeout(r, 0));
    expect(ix.latest(TOKEN_A)).toBeNull(); // before retryMs: no new read
    t = 16_000; // after a failure the next try waits retryMs, not refreshMs, and goes on from where it stopped
    ix.latest(TOKEN_A);
    await new Promise((r) => setTimeout(r, 0));
    await ix.refresh();
    expect(ix.latest(TOKEN_A)).toEqual({ verdict: 2, reportBlock: 228, reportHash: hash(228), block: 230, tx: txOf(4) });
    expect(ix.summary()?.count).toBe(3);
  });

  it('is off without a deploy block in config', async () => {
    const { chain, spans } = fakeChain(events, { n: 240 });
    const ix = index(chain, { fromBlock: null });
    await ix.refresh();
    expect(ix.enabled).toBe(false);
    expect(ix.summary()).toBeNull();
    expect(spans).toEqual([]);
  });
});

describe('attestations on /v1/token and /v1/tokens', () => {
  const report = (token: string) => ({ token, chainId: 1990, block: 300, route: null, trip: null, facts: { name: 'Sample', symbol: 'SMPL' }, maxTaxBps: null, verdict: 2, reasons: [] });

  async function setup() {
    let asked = '';
    const pool: PoolLike = { run: async <T,>() => report(asked) as unknown as T };
    const { service } = replayTokenService('board', { pool });
    const board = await service.list();
    const token = board.tokens.find((t) => !t.fixture)!.token;
    asked = token;
    const ix = index(fakeChain([{ block: 230, tx: 9, index: 0, subject: token, verdict: 3, reportBlock: 228 }], { n: 240 }).chain);
    await ix.refresh();
    return { app: buildApp({ config, tokens: service, attestations: ix }), token };
  }

  it('a token report carries its latest attestation, worded in the reader language', async () => {
    const { app, token } = await setup();
    const en = (await app.inject({ method: 'GET', url: '/v1/token/' + token })).json();
    expect(en.attestation).toEqual({ verdict: 3, reportBlock: 228, reportHash: hash(228), block: 230, tx: txOf(9), verdictLabel: expect.any(String) });
    const ms = (await app.inject({ method: 'GET', url: '/v1/token/' + token, headers: { 'accept-language': 'ms' } })).json();
    expect(ms.attestation.verdictLabel).not.toBe(en.attestation.verdictLabel);
    // A token never attested says so with null.
    const other = (await app.inject({ method: 'GET', url: '/v1/token/0x00000000000000000000000000000000000000cc' })).json();
    expect(other.attestation).toBeNull();
  });

  it('the board carries each token attestation and the totals', async () => {
    const { app, token } = await setup();
    const body = (await app.inject({ method: 'GET', url: '/v1/tokens' })).json();
    expect(body.attestations).toEqual({ count: 1, batches: 1, tokens: 1, last: { block: 230, tx: txOf(9) }, toBlock: 240 });
    const row = body.tokens.find((t: { token: string }) => t.token === token);
    expect(row.attested).toMatchObject({ verdict: 3, block: 230, tx: txOf(9) });
    expect(body.tokens.filter((t: { attested: unknown }) => t.attested === null).length).toBe(body.tokens.length - 1);
  });

  it('without attestations configured the answers keep their old shape', async () => {
    const { service } = replayTokenService('board', { pool: { run: async <T,>() => report('0x00000000000000000000000000000000000000cc') as unknown as T } });
    const app = buildApp({ config, tokens: service });
    const body = (await app.inject({ method: 'GET', url: '/v1/tokens' })).json();
    expect('attestations' in body).toBe(false);
    expect('attested' in body.tokens[0]).toBe(false);
  });
});
