// Thin client for the Kawal HTTP API. Every answer is shown as returned; text the API words (warnings,
// verdicts) arrives in the language asked for with `?lang=`.

export type Level = 'info' | 'caution' | 'danger';

export interface ApiWarning {
  id: string;
  level: Level;
  levelLabel: string;
  title: string;
  detail: string;
  subject: string | null;
}

export interface ApiPreview {
  mode: 'fork' | 'limited';
  block: number;
  from: string;
  to: string | null;
  assumeFunded: boolean;
  success: boolean;
  revertReason: string | null;
  gasUsed: string | null;
  native: { address: string; before: string; after: string; delta: string; gasCost?: string }[];
  tokens: { token: string; symbol: string | null; decimals: number | null; before: string; after: string; delta: string; difference: string }[];
  nfts: { token: string; tokenId: string; direction: 'in' | 'out' }[];
  approvals: { token: string; kind: string; spender: string; amount: string | null; unlimited: boolean; approved: boolean }[];
  calls: { depth: number; type: string; from: string; to: string | null; value: string; function: string | null; selector: string | null; error: string | null }[];
  warnings: ApiWarning[];
  names: Record<string, string>;
  usd: { qie: { price: number } | null; tokens: Record<string, { price: number }> };
  contracts: Record<string, { verified: boolean | null; name: string | null }>;
}

export interface ApiLeg {
  ok: boolean;
  taxBps: number | null;
  reason: string | null;
}

/** The attester wallet's latest verdict for a token on KawalAttest (null = none yet). */
export interface ApiAttestation {
  verdict: 1 | 2 | 3;
  verdictLabel: string;
  reportBlock: number;
  reportHash: string;
  block: number;
  tx: string;
}

export interface ApiTokenReport {
  token: string;
  block: number;
  verdict: 1 | 2 | 3;
  verdictLabel: string;
  maxTaxBps: number | null;
  reportHash: string;
  checkedAt: number;
  cached: boolean;
  route: { pair: string; path: string[]; amountInWei: string } | null;
  trip: { buy: ApiLeg; transfer: ApiLeg | null; sell: ApiLeg | null; sellable: boolean } | null;
  facts: {
    verified: boolean | null;
    name: string | null;
    symbol: string | null;
    decimals: number | null;
    totalSupply: string | null;
    owner: string | null;
    ownerPowers: string[];
    topHolders: { address: string; bps: number }[] | null;
    lpBurnedBps: number | null;
  };
  reasons: { code: string; text: string }[];
  /** Absent when the server reads no attestations. */
  attestation?: ApiAttestation | null;
}

export interface ApiBoardEntry {
  token: string;
  pairs: string[];
  fixture: boolean;
  report: {
    verdict: 1 | 2 | 3;
    verdictLabel: string;
    maxTaxBps: number | null;
    block: number;
    checkedAt: number;
    symbol: string | null;
    name?: string | null;
    sellable: boolean | null;
    /** Most severe first (config `tokenCheck.reasonOrder`), worded in the request's language. */
    reasons?: { code: string; params: Record<string, string | number>; text: string }[];
  } | null;
  attested?: ApiAttestation | null;
}

export interface ApiBoard {
  builtAt: number;
  refreshHours?: number;
  /** Reason code → how many tokens other people listed carry it, most severe first. */
  reasonCounts?: Record<string, number>;
  tokens: ApiBoardEntry[];
  attestations?: { count: number; batches: number; tokens: number; last: { block: number; tx: string } | null; toBlock: number } | null;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, lang: string, init?: RequestInit): Promise<T> {
  const sep = path.includes('?') ? '&' : '?';
  let res: Response;
  try {
    res = await fetch(path + sep + 'lang=' + encodeURIComponent(lang), init);
  } catch {
    throw new ApiError(0, '');
  }
  const body = (await res.json().catch(() => null)) as { message?: string } | null;
  if (!res.ok) throw new ApiError(res.status, typeof body?.message === 'string' ? body.message : '');
  return body as T;
}

export interface SimulateInput {
  from: string;
  to: string | null;
  data: string;
  value: string;
  assumeFunded: boolean;
}

export const simulate = (input: SimulateInput, lang: string) =>
  request<ApiPreview>('/v1/simulate', lang, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...input, value: input.value || '0' }),
  });

export const tokenReport = (address: string, lang: string) => request<ApiTokenReport>('/v1/token/' + address, lang);
export const tokenBoard = (lang: string) => request<ApiBoard>('/v1/tokens', lang);

export interface ApiSwapConfig {
  router: string;
  chainId: number;
  maxAmountWei: string;
  staleAfterBlocks: number;
  tokens: { address: string; symbol: string; decimals: number }[];
}

export interface ApiQuote {
  block: number;
  router: string;
  path: string[];
  amountIn: string;
  priced: boolean;
  poolQuote: string;
  /** The bought token's own `symbol()` and `decimals()`; null where it did not answer. */
  token: { symbol: string | null; decimals: number | null };
  measured: { delivered: string; buyTaxBps: number; sellTaxBps: number; oracleDevBps: number } | null;
  refusal: { error: string; args: string[] } | null;
  /** The token's QIE Oracle feed was too old: the swap is guarded by a trial sale instead of the oracle check. */
  oracleStale?: { feed: string; ageSeconds: number; maxAgeSeconds: number } | null;
  guard: { minOut: string; maxTaxBps: number; maxOracleDevBps: number; probeBps: number; maxOracleAge: number };
  ack: 'oracle-deviation' | null;
  deadline: number;
  staleAfterBlocks: number;
  tx: { chainId: number; from: string; to: string; data: string; value: string; gas: string };
  preview: ApiPreview;
}

export const swapConfig = (lang: string) => request<ApiSwapConfig>('/v1/swap/config', lang);
export const swapQuote = (input: { from: string; tokenOut: string; amountIn: string }, lang: string) =>
  request<ApiQuote>('/v1/swap/quote', lang, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });

/** The fields of one GET /v1/approvals item that the page shows (the answer carries a few more). */
export interface ApiApproval {
  token: string;
  symbol: string | null;
  decimals: number | null;
  kind: 'erc20' | 'operator';
  amount: string | null;
  unlimited: boolean;
  spender: string;
  spenderName: string | null;
  spenderHasCode: boolean | null;
  spenderVerified: boolean | null;
  grantedBlock: number;
  ageSeconds: number;
  warnings: ApiWarning[];
  revoke: { to: string; data: string };
}

export interface ApiApprovals {
  owner: string;
  name: string | null;
  block: number;
  items: ApiApproval[];
  cleared: number;
  unreadable: number;
  truncated: boolean;
}

export const approvals = (owner: string, lang: string) => request<ApiApprovals>('/v1/approvals/' + encodeURIComponent(owner), lang);

export interface ApiWatch {
  id: string;
  address: string;
  name: string | null;
  token: string;
  webhook: { url: string; secret: string; signature: string } | null;
  feeds: { json: string; atom: string };
}

export interface ApiFeedItem {
  id: number;
  code: string;
  block: number;
  tx: string | null;
  link: string;
  title: string;
  level: string;
  created: string;
}

export interface ApiFeed {
  id: string;
  title: string;
  items: ApiFeedItem[];
}

const json = (body: unknown) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
export const createWatch = (input: { address: string; webhook: string }, lang: string) =>
  request<ApiWatch>('/v1/watch', lang, json({ address: input.address, webhook: input.webhook || undefined }));
export const stopWatch = (id: string, token: string, lang: string) =>
  request<null>('/v1/watch/' + encodeURIComponent(id), lang, { method: 'DELETE', headers: { authorization: 'Bearer ' + token } });
export const watchFeed = (id: string, lang: string) => request<ApiFeed>('/v1/watch/' + encodeURIComponent(id) + '/feed', lang);

/** GET /v1/lend/:owner (PRD 4.9): the fields the page shows. USD values use QIELend's own oracle. */
export interface ApiLend {
  account: string;
  name: string | null;
  block: number;
  active: boolean;
  markets: ApiLendMarket[];
  health: number | null;
  healthAlertBelow: number;
  partial: boolean;
  qiePriceUsd: number | null;
  liquidationQiePrice: number | null;
  shortfallUsd: number | null;
  suppliedUsd: number;
  borrowedUsd: number;
  collateralUsd: number;
  scenario: LendScenario;
  slider: { minPct: number; maxPct: number; stepPct: number };
}

export interface ApiLendMarket {
  market: string;
  symbol: string;
  decimals: number;
  entered: boolean;
  collateralFactorBps: number;
  /** Underlying base units (decimal strings) and their USD value; USD is null without a price. */
  supplied: string;
  suppliedUsd: number | null;
  borrowed: string;
  borrowedUsd: number | null;
}

export interface LendScenario {
  collateralQie: number;
  collateralOther: number;
  borrowQie: number;
  borrowOther: number;
}

export const lend = (owner: string, lang: string) => request<ApiLend>('/v1/lend/' + encodeURIComponent(owner), lang);

/** GET /v1/plans (decision 0069): `planId` is a plan's id on KawalPlans; `contract` is null until it is deployed. */
export interface ApiPlans {
  chainId: number;
  deployed: boolean;
  contract: string | null;
  treasury: string;
  token: { address: string; symbol: string; decimals: number };
  period: { days: number; seconds: number };
  plans: { planId: number; id: string; name: string; for: string; adds: string; price: number; priceBaseUnits: string; limitsTimes: number; paid: boolean }[];
}
export type ApiPlan = ApiPlans['plans'][number];

/** GET /v1/plans/:owner: each paid plan read from KawalPlans at `block` (paidUntil in Unix seconds, 0 = never paid). */
export type ApiAccountPlans =
  | { deployed: false; account: string; name: string | null }
  | { deployed: true; contract: string; account: string; name: string | null; block: number; current: string; balance: string; checkedAt: number; plans: { planId: number; id: string; paidUntil: number; active: boolean; price: string }[] };

export const plansList = (lang: string) => request<ApiPlans>('/v1/plans', lang);
export const accountPlans = (owner: string, lang: string) => request<ApiAccountPlans>('/v1/plans/' + encodeURIComponent(owner), lang);

/** GET /v1/keys/challenge (decision 0073): the Sign-In with Ethereum message the wallet signs for an API key. */
export interface ApiKeyChallenge {
  account: string;
  message: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
}
/** POST /v1/keys: the key, in this answer only; `paidUntil` (Unix seconds) is when it stops working. */
export interface ApiKeyIssued {
  key: string;
  header: string;
  account: string;
  plan: string;
  planId: number;
  limitsTimes: number;
  paidUntil: number;
}
export const keyChallenge = (account: string, lang: string) => request<ApiKeyChallenge>('/v1/keys/challenge?account=' + encodeURIComponent(account), lang);
export const createKey = (body: { account: string; message: string; signature: string }, lang: string) =>
  request<ApiKeyIssued>('/v1/keys', lang, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export interface ApiStatus {
  checkedAt: number;
  endpoints: { host: string; height: number | null; latencyMs: number | null }[];
  block: number | null;
  feeds: { feed: string; ageSeconds: number | null }[];
  qie: { oracle: number | null; dex: number | null; diffBps: number | null };
  /** What the RPC answers to `eth_simulateV1`; null when it gave no answer. Absent from older servers. */
  gap?: { method: string; host: string; available: boolean; code: number | null; message: string | null } | null;
  limits: { oracleMaxAgeSeconds: number; oracleDevBps: number; cacheSeconds: number };
}

export const networkStatus = (lang: string) => request<ApiStatus>('/v1/status', lang);

export interface ApiStats {
  generatedAt: number;
  since: string | null;
  counters: Record<string, number>;
  uniqueTokens: number;
  daily: { day: string; kind: string; n: number }[];
  days: number;
  swaps: { deployed: false } | { deployed: true; swaps: number; wallets: number; internalSwaps: number; toBlock: number } | null;
  excludes: { internalRanges: string[]; internalHeader: string; internalWallets: string[] };
  /** Rows taken out because they were the project's own runs or a review session (ADR 0036). */
  excluded: { day: string; kind: string; n: number; reason: 'ownTests' | 'review' }[];
}

export interface ApiOperation {
  operationId: string;
  tags: string[];
  summary: string;
  description: string;
  'x-rate-limit'?: { perMinute: number } | { perDay: number };
}

export interface ApiOpenApi {
  openapi: string;
  info: { title: string; version: string };
  tags: { name: string; description: string }[];
  paths: Record<string, Partial<Record<'get' | 'post' | 'delete', ApiOperation>>>;
  'x-kawal': {
    chainId: number;
    limits: {
      simulateTimeoutSeconds: number;
      simulateMaxDataBytes: number;
      swapMaxAmountWei: string;
      swapDefaultSlipBps: number;
      watchFeedItems: number;
      watchRetentionDays: number;
      oracleMaxAgeSeconds: number;
    };
    mcp: { path: string; tools: string[]; companion: { name: string; url: string } };
  };
}

export const openApi = (lang: string) => request<ApiOpenApi>('/openapi.json', lang);

export const usageStats = (lang: string) => request<ApiStats>('/v1/stats', lang);

export interface ApiTokenMove {
  token: string;
  symbol: string | null;
  decimals: number | null;
  from: string;
  to: string;
  amount: string;
}

export interface ApiTxRecord {
  hash: string;
  status: 'success' | 'reverted' | 'pending';
  block: number | null;
  from: string;
  to: string | null;
  contractCreated: string | null;
  nonce: number;
  value: string;
  fee: string | null;
  call: { name: string; args: unknown[] } | null;
  selector: string | null;
  transfers: ApiTokenMove[];
  approvals: (Omit<ApiTokenMove, 'from' | 'to'> & { owner: string; spender: string; unlimited: boolean })[];
  events: { address: string; name: string | null; args: Record<string, unknown> | null }[];
  eventsOmitted: number;
  names: Record<string, string>;
}

export const txRecord = (hash: string, lang: string) => request<ApiTxRecord>('/v1/tx/' + encodeURIComponent(hash), lang);
