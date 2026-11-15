// Approvals (PRD 4.7) offline: the explorer getLogs window split, the latest log per pair, R01–R04 on
// current values, the revoke transaction, name lookups and the HTTP route. Logs follow the shape the
// QIE explorer answers (topics padded with null, hex block/time/logIndex).
import { decodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { APPROVAL, APPROVAL_FOR_ALL, ExplorerLogsError, parseLog, scanApprovalLogs } from '../src/approvals/logs.js';
import { nameLabel } from '../src/approvals/names.js';
import type { ApprovalReader } from '../src/approvals/reader.js';
import { ApprovalService } from '../src/approvals/service.js';
import { loadConfig } from '../src/config.js';
import { erc20Abi, erc721Abi } from '../src/engine/abi.js';
import type { Fetcher } from '../src/engine/explorer.js';

const config = loadConfig();
const OWNER = '0x2d0aecc715e105bc223110387f73c35b04d3d2e6';
const TOKEN_A = '0x00000000000000000000000000000000000000a0';
const TOKEN_B = '0x00000000000000000000000000000000000000b0';
const NFT = '0x00000000000000000000000000000000000000c0';
const ROUTER = '0x00000000000000000000000000000000000000d1'; // verified contract
const WALLET = '0x00000000000000000000000000000000000000e1'; // no code
const SHADY = '0x00000000000000000000000000000000000000f1'; // unverified contract
const pad = (a: string) => '0x' + a.slice(2).padStart(64, '0');
const MAX = 2n ** 256n - 1n;

function log(topic0: string, token: string, spender: string, block: number, extra: (string | null)[] = [null]) {
  return {
    address: token,
    blockNumber: '0x' + block.toString(16),
    timeStamp: '0x' + (1_700_000_000 + block).toString(16),
    logIndex: '0x0',
    data: '0x',
    topics: [topic0, pad(OWNER), pad(spender), ...extra],
  };
}

const LOGS = [
  log(APPROVAL, TOKEN_A, ROUTER, 100),
  log(APPROVAL, TOKEN_A, ROUTER, 300), // latest for the pair
  log(APPROVAL, TOKEN_A, WALLET, 200),
  log(APPROVAL, TOKEN_B, SHADY, 250),
  log(APPROVAL, TOKEN_B, ROUTER, 260), // now zero → cleared
  log(APPROVAL, NFT, ROUTER, 270, [pad('0x07')]), // ERC-721 single token: skipped
  log(APPROVAL_FOR_ALL, NFT, SHADY, 280),
];

/** Answers getLogs from LOGS, capped at `page` rows per answer like the explorer. */
function explorer(page: number, status = 200) {
  const urls: string[] = [];
  const fetcher: Fetcher = async (url) => {
    urls.push(url);
    const q = new URL(url).searchParams;
    const from = Number(q.get('fromBlock'));
    const to = Number(q.get('toBlock'));
    const rows = LOGS.filter((l) => l.topics[0] === q.get('topic0') && l.topics[1] === q.get('topic1')).filter((l) => {
      const b = parseInt(l.blockNumber, 16);
      return b >= from && b <= to;
    });
    return { status, body: rows.length ? { status: '1', message: 'OK', result: rows.slice(0, page) } : { status: '0', message: 'No logs found', result: [] } };
  };
  return { fetcher, urls };
}

const allowance: Record<string, bigint> = { [`${TOKEN_A}:${ROUTER}`]: MAX, [`${TOKEN_A}:${WALLET}`]: 5_000_000n, [`${TOKEN_B}:${SHADY}`]: MAX, [`${TOKEN_B}:${ROUTER}`]: 0n };
const reader: ApprovalReader = {
  head: async () => ({ block: 1000, time: 1_700_000_000 + 1000 + 86_400 }),
  allowances: async (_o, pairs) => pairs.map((p) => allowance[`${p.token}:${p.spender}`] ?? null),
  operators: async (_o, pairs) => pairs.map(() => true),
  hasCode: async (list) => list.map((a) => a !== WALLET),
  tokens: async (list) => list.map((a) => ({ symbol: a === TOKEN_A ? 'AAA' : a === TOKEN_B ? '<b>B</b>' : null, decimals: a === NFT ? null : 6 })),
};
const contracts = { get: async (a: string) => ({ verified: a === ROUTER, name: a === ROUTER ? 'Router' : null, abi: null }) };

function service(page = 1000, maxRequests = 24, fetcher = explorer(page).fetcher) {
  return new ApprovalService({
    rules: config.rules,
    limits: { ...config.limits.approvals, explorerPageSize: page, maxExplorerRequests: maxRequests, fromBlock: 0 },
    reader,
    logs: { api: 'https://explorer.test/api', fetcher, timeoutMs: 1000 },
    contracts,
  });
}

describe('approval logs', () => {
  it('parses explorer rows and skips ERC-721 single-token approvals', () => {
    expect(parseLog(LOGS[0]!)).toMatchObject({ kind: 'erc20', token: TOKEN_A, spender: ROUTER, block: 100 });
    expect(parseLog(LOGS[5]!)).toBeNull();
    expect(parseLog(LOGS[6]!)).toMatchObject({ kind: 'operator', token: NFT, spender: SHADY });
    expect(parseLog({ ...LOGS[0]!, topics: ['0x' + '1'.repeat(64)] })).toBeNull();
  });

  it('splits a full page into halves until every window fits', async () => {
    const { fetcher, urls } = explorer(2);
    const scan = await scanApprovalLogs(OWNER, 0, 1000, { api: 'https://explorer.test/api', fetcher, timeoutMs: 1000, pageSize: 2, maxRequests: 50 });
    expect(scan.truncated).toBe(false);
    expect(scan.logs).toHaveLength(LOGS.length - 1);
    expect(urls.length).toBeGreaterThan(2);
    expect(urls.every((u) => u.includes('topic0_1_opr=and') && u.includes('topic1=' + pad(OWNER)))).toBe(true);
  });

  it('says truncated when the request budget runs out', async () => {
    const scan = await scanApprovalLogs(OWNER, 0, 1000, { api: 'https://explorer.test/api', fetcher: explorer(2).fetcher, timeoutMs: 1000, pageSize: 2, maxRequests: 3 });
    expect(scan.truncated).toBe(true);
  });

  it('throws when the explorer answers an error status', async () => {
    const opts = { api: 'https://explorer.test/api', fetcher: explorer(10, 502).fetcher, timeoutMs: 1000, pageSize: 10, maxRequests: 5 };
    await expect(scanApprovalLogs(OWNER, 0, 1000, opts)).rejects.toBeInstanceOf(ExplorerLogsError);
  });
});

describe('ApprovalService', () => {
  it('lists open approvals with R01–R04, most severe first, and counts cleared ones', async () => {
    const r = await service().list(OWNER.toUpperCase().replace('0X', '0x'));
    expect(r).toMatchObject({ owner: OWNER, block: 1000, cleared: 1, unreadable: 0, truncated: false });
    const ids = (token: string, spender: string) => r.items.find((i) => i.token === token && i.spender === spender)?.warnings.map((w) => `${w.id}:${w.level}`);
    expect(ids(TOKEN_A, ROUTER)).toEqual(['R01:caution']);
    expect(ids(TOKEN_A, WALLET)).toEqual(['R02:danger']);
    expect(ids(TOKEN_B, SHADY)).toEqual(['R01:danger', 'R04:caution']);
    expect(ids(NFT, SHADY)).toEqual(['R03:caution', 'R04:caution']);
    expect(r.items).toHaveLength(4);
    expect(r.items.at(-1)?.warnings.every((w) => w.level !== 'danger')).toBe(true);
    const router = r.items.find((i) => i.spender === ROUTER)!;
    expect(router).toMatchObject({ grantedBlock: 300, unlimited: true, spenderVerified: true, spenderName: 'Router', ageSeconds: 700 + 86_400 });
  });

  it('carries the exact revoke transaction for each kind', async () => {
    const r = await service().list(OWNER);
    const erc20 = r.items.find((i) => i.kind === 'erc20')!;
    expect(erc20.revoke.to).toBe(erc20.token);
    expect(decodeFunctionData({ abi: erc20Abi, data: erc20.revoke.data as `0x${string}` })).toMatchObject({ functionName: 'approve', args: [expect.any(String), 0n] });
    const op = r.items.find((i) => i.kind === 'operator')!;
    expect(decodeFunctionData({ abi: erc721Abi, data: op.revoke.data as `0x${string}` })).toMatchObject({ functionName: 'setApprovalForAll', args: [expect.any(String), false] });
  });

  it('reuses a cached report within cacheSeconds', async () => {
    const ex = explorer(1000);
    const s = service(1000, 24, ex.fetcher);
    await s.list(OWNER);
    const asked = ex.urls.length;
    await s.list(OWNER);
    expect(ex.urls.length).toBe(asked);
  });
});

describe('names', () => {
  it('accepts one-level names of the configured tld only', () => {
    expect(nameLabel('QKULK75527.qie', 'qie')).toBe('qkulk75527');
    expect(nameLabel('a.b.qie', 'qie')).toBeNull();
    expect(nameLabel('-bad.qie', 'qie')).toBeNull();
    expect(nameLabel('alice.eth', 'qie')).toBeNull();
  });
});

describe('GET /v1/approvals/:owner', () => {
  const app = buildApp({
    config,
    approvals: { service: service(), resolve: async (label) => (label === 'alice' ? OWNER : null) },
  });

  it('answers an address with worded warnings and keeps token text as data', async () => {
    const res = await app.inject({ method: 'GET', url: `/v1/approvals/${OWNER}?lang=ms` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.name).toBeNull();
    expect(body.items[0].warnings[0]).toMatchObject({ title: expect.any(String), detail: expect.any(String), levelLabel: expect.any(String) });
    expect(body.items.some((i: { symbol: string }) => i.symbol === '<b>B</b>')).toBe(true);
    expect(res.headers['access-control-allow-origin']).toBe('*');
  });

  it('resolves a name and refuses unknown names and bad input', async () => {
    const ok = await app.inject({ method: 'GET', url: '/v1/approvals/alice.qie' });
    expect(ok.json()).toMatchObject({ owner: OWNER, name: 'alice.qie' });
    const missing = await app.inject({ method: 'GET', url: '/v1/approvals/nobody.qie' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error).toBe('name_not_found');
    const bad = await app.inject({ method: 'GET', url: '/v1/approvals/0x1234' });
    expect(bad.statusCode).toBe(400);
  });

  it('answers 503 when the explorer is down', async () => {
    const down = buildApp({ config, approvals: { service: service(10, 5, explorer(10, 502).fetcher), resolve: async () => null } });
    const res = await down.inject({ method: 'GET', url: `/v1/approvals/${OWNER}` });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toBe('explorer_unavailable');
  });
});
