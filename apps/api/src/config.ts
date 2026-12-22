// Loads and validates config/*.json. Code reads these values; it never holds them.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { pricingProblems, pricingSchema, type Pricing } from './plans/pricing.js';

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'expected a 20-byte hex address');
const nullableAddress = address.nullable();
const nullableTxHash = z.string().regex(/^0x[0-9a-fA-F]{64}$/).nullable();
const httpsUrl = z.url({ protocol: /^https$/ });
// An RPC is HTTPS, or a loopback anvil (scripts/swap-fork-e2e.sh points the API at a local fork that has the router).
const rpcUrl = z.union([httpsUrl, z.url({ protocol: /^http$/, hostname: /^127\.0\.0\.1$/ })]);

const token = z.object({ address, symbol: z.string().min(1), decimals: z.number().int().min(0).max(36) });

export const mainnetSchema = z.object({
  chainId: z.literal(1990),
  name: z.string(),
  nativeCurrency: z.object({ name: z.string(), symbol: z.string(), decimals: z.literal(18) }),
  hardfork: z.literal('shanghai'),
  blockTimeSeconds: z.number().positive(),
  rpc: z.array(rpcUrl).min(1),
  getLogsMaxBlocks: z.number().int().positive(),
  explorer: z.object({ url: httpsUrl, api: httpsUrl, apiV2: httpsUrl, logsMaxResults: z.number().int().positive() }),
  tokens: z.record(z.string(), token),
  stables: z.array(z.string()),
  qiedex: z.object({
    router: address,
    factory: address,
    feeNumerator: z.number().int().positive(),
    feeDenominator: z.number().int().positive(),
    pairs: z.record(z.string(), address),
  }),
  oracle: z.object({
    decimals: z.number().int(),
    feeds: z.record(z.string(), address),
    tokenFeeds: z.record(z.string(), z.string()),
  }),
  lend: z.object({
    comptroller: address,
    markets: z.record(z.string(), z.object({ market: address, underlying: z.string() })),
  }),
  names: z.object({ registry: address, tld: z.string(), displayOnly: z.literal(true), product: z.string().min(1), app: httpsUrl, paymentContract: address }),
  qieWallet: z.object({ name: z.string().min(1), rdns: z.string().min(3), url: httpsUrl }),
  /** QIE's own read-only MCP server; /docs shows how to install Kawal's next to it. */
  walletMcp: z.object({ name: z.string().min(1), url: z.url({ protocol: /^https$/ }) }),
  absentCanonical: z.record(z.string(), address),
  attesters: z.record(z.string(), address),
  kawal: z.object({
    router: nullableAddress,
    attest: nullableAddress,
    lens: nullableAddress,
    /** KawalPlans (decision 0069): null until it is deployed; until then /plans takes no payment. */
    plans: nullableAddress.default(null),
    /** Where KawalPlans sends every plan payment; /plans and GET /v1/plans show it. */
    plansTreasury: address,
    fixtures: z.record(z.string(), nullableAddress),
    /** Block the router was deployed in; /stats reads GuardedSwap events from here. */
    routerBlock: z.number().int().nonnegative().nullable().default(null),
    /** Block KawalAttest was deployed in; /v1/token reads Attested events from here. */
    attestBlock: z.number().int().nonnegative().nullable().default(null),
    /** Block KawalPlans was deployed in; deploy/plans-notify.sh starts reading its payments there. */
    plansBlock: z.number().int().nonnegative().nullable().default(null),
    /** Transactions /judge links to (PRD 4.11): a guarded swap that went through and one the router refused. */
    evidence: z.object({ guarded: nullableTxHash, rejected: nullableTxHash }).default({ guarded: null, rejected: null }),
    /** The project's own wallets (deployer, attester, demo): their swaps are counted apart as internal (K16). */
    internalWallets: z.array(address).default([]),
  }),
});

const positiveInt = z.number().int().positive();

export const limitsSchema = z.object({
  pool: z.object({
    size: positiveInt.max(8),
    host: z.enum(['127.0.0.1', '::1']),
    basePort: z.number().int().min(1024).max(65000),
    hardfork: z.literal('shanghai'),
    startupTimeoutMs: positiveInt,
    rpcTimeoutMs: positiveInt,
    /** Exits a fork may have before its slot waits `reviveSeconds`; reset after a finished job. */
    maxRestarts: z.number().int().min(0),
    /** A stopped slot (budget spent, or fork not started in time) is launched again after this long, without limit. */
    reviveSeconds: positiveInt.default(60),
  }),
  simulate: z.object({
    timeoutMs: positiveInt,
    maxQueue: z.number().int().min(0),
    maxDataBytes: positiveInt,
    cacheWindowBlocks: z.number().int().min(0),
    fallbackGas: positiveInt,
    assumeFundedWei: z.string().regex(/^[1-9][0-9]*$/, 'expected a positive decimal integer string'),
    maxNativeRows: positiveInt,
    maxCacheEntries: positiveInt,
    receiptPollMs: positiveInt,
    receiptWaitMs: positiveInt,
  }),
  rateLimit: z.object({ simulatePerMinutePerIp: positiveInt, windowMs: positiveInt, maxTrackedIps: positiveInt }),
  explorer: z.object({ abiCacheHours: positiveInt, timeoutMs: positiveInt, maxLookupsPerPreview: z.number().int().min(0) }),
  tokenCheck: z.object({
    probeAddress: address,
    probeRecipient: address,
    probeFundingWei: z.string().regex(/^[1-9][0-9]*$/),
    maxBuyWei: z.string().regex(/^[1-9][0-9]*$/),
    maxReserveBps: positiveInt.max(10000),
    gasLimit: positiveInt,
    cacheMinutes: positiveInt,
    freshPerMinutePerIp: positiveInt,
    maxCachedReports: positiveInt,
    topHolders: positiveInt.max(50),
    deadAddresses: z.array(address),
    verdict: z.object({ severeTaxBps: positiveInt.max(10000), cautionTaxBps: positiveInt.max(10000), topHolderBps: positiveInt.max(10000) }),
    boardRefreshHours: positiveInt,
    boardReadConcurrency: positiveInt.max(16),
    boardReadRetries: z.number().int().min(0).max(10),
    boardRetryMs: positiveInt,
    boardRetryMinutes: positiveInt,
    boardBackoffMaxMs: positiveInt,
    /** Most severe first: sorts the board, each board row's reasons and `reasonCounts` (decision 0049). */
    reasonOrder: z.array(z.enum(['buyFailed', 'sellFailed', 'severeTax', 'tax', 'ownerPowers', 'topHolder', 'emptyPool', 'unverified', 'noPool'])).min(1),
  }),
  /** GET /badge/token/<address>.svg (decision 0070): shows a report Kawal already holds, never a new check. */
  badge: z.object({
    /** How long browsers and caches keep a badge. */
    cacheSeconds: positiveInt,
    /** A report older than this shows grey, like a token not checked yet. */
    maxReportAgeHours: positiveInt,
  }),
  // PRD 4.10 defaults for POST /v1/swap/quote; `enabled: false` closes /swap without a code change (PRD 7 R1).
  swap: z.object({
    enabled: z.boolean(),
    slipBps: z.number().int().min(0).max(5000),
    probeBps: z.number().int().min(0).max(500),
    taxMarginBps: z.number().int().min(0).max(10000),
    maxTaxBps: z.number().int().min(0).max(10000),
    oracleQuietBps: z.number().int().min(0).max(10000),
    oracleQuietMaxBps: z.number().int().min(0).max(10000),
    oracleMarginBps: z.number().int().min(0).max(10000),
    maxOracleAgeSeconds: positiveInt,
    /** A feed older than maxOracleAgeSeconds: guard the swap like an unpriced token (trial sale) instead of refusing it. */
    staleOracleFallback: z.boolean(),
    deadlineSeconds: positiveInt,
    maxAmountWei: z.string().regex(/^[1-9][0-9]*$/),
    quotePerMinutePerIp: positiveInt,
    /** Gas limit of the previewed call, and the most a quote ever asks the wallet to sign with. */
    gasLimit: positiveInt,
    /** Margin over the preview's gas for the signed call; under 100% so QIE bills what runs (ADR 0029). */
    gasMarginBps: z.number().int().min(0).max(9999),
    tokens: z.array(z.string().regex(/^[a-zA-Z]\w*$/)),
  }),
  approvals: z.object({
    /** First block searched for Approval / ApprovalForAll logs. */
    fromBlock: z.number().int().min(0),
    /** Most rows the explorer's getLogs returns in one answer; a full page means the window is split. */
    explorerPageSize: positiveInt,
    /** Most explorer requests one scan may make; past it the answer says `truncated`. */
    maxExplorerRequests: positiveInt,
    /** Most (token, spender) pairs read and listed. */
    maxPairs: positiveInt,
    readConcurrency: positiveInt,
    cacheSeconds: z.number().int().min(0),
    maxCachedOwners: positiveInt,
    /** Blocks the page waits for a revoke receipt before it stops polling. */
    revokeWaitBlocks: positiveInt,
    perMinutePerIp: positiveInt,
  }),
  /** GET /v1/tx/:hash, a mined transaction read back and decoded (PRD 3.1 module 12). */
  txLookup: z.object({
    perMinutePerIp: positiveInt,
    cacheSeconds: z.number().int().min(0),
    maxCached: positiveInt,
    maxLogs: positiveInt,
    maxTokenReads: positiveInt,
    maxExplorerLookups: positiveInt,
  }),
  /** QIELend reads (PRD 4.9). `qieToken` = the config token whose markets move with the QIE price. */
  lend: z.object({
    perMinutePerIp: positiveInt,
    cacheSeconds: z.number().int().min(0),
    maxCachedAccounts: positiveInt,
    readConcurrency: positiveInt.max(8),
    qieToken: z.string().min(1),
    /** Range of the page's "if QIE moves X%" slider. */
    sliderMinPct: z.number().int().min(-99).max(0),
    sliderMaxPct: z.number().int().positive(),
    sliderStepPct: positiveInt,
  }),
  /** GET /v1/plans/:owner (decision 0069), and how many blocks /plans waits for each payment receipt. */
  plans: z.object({ perMinutePerIp: positiveInt, cacheSeconds: z.number().int().min(0), maxCachedAccounts: positiveInt, waitBlocks: positiveInt }),
  /**
   * API keys for paid plans (decision 0073). `enabled: false` removes /v1/keys* and ignores the header. A request whose
   * `header` carries a live key gets every per-IP limit multiplied by its plan's `limitsTimes` (config/pricing.json).
   */
  keys: z.object({
    enabled: z.boolean(),
    header: z.string().regex(/^x-[a-z0-9-]+$/),
    /** GET /v1/keys/challenge and POST /v1/keys together, per client IP. */
    perMinutePerIp: positiveInt,
    /** How long a message to sign stays valid; at most ten minutes. */
    challengeSeconds: positiveInt.max(600),
  }),
  /**
   * Pay per call (decision 0075). `enabled: false` ignores the header. A request whose `header` carries the hash of a
   * successful transfer of at least `priceBaseUnits` QUSDC to the plans treasury, mined in the last `maxAgeBlocks`,
   * passes every per-IP limit once; each transfer pays for one call.
   */
  perCall: z.object({
    enabled: z.boolean(),
    header: z.string().regex(/^x-[a-z0-9-]+$/),
    priceBaseUnits: z.string().regex(/^[1-9][0-9]*$/),
    maxAgeBlocks: positiveInt,
    /** Payment headers per IP per minute that are read from the chain and refused (decision 0077). */
    refusedPerMinutePerIp: positiveInt,
  }),
  web: z.object({
    assetMaxAgeSeconds: positiveInt,
    fileMaxAgeSeconds: positiveInt,
    /** Files served under a content-hashed name; the plain path is an uncached redirect (ADR 0023). */
    versionedFiles: z.array(z.string().regex(/^\/[\w./-]+\.\w+$/)),
    /** How long the token page waits for the public RPC when a visitor reads a verdict on chain. */
    chainReadTimeoutMs: positiveInt,
    contentSecurityPolicy: z.string().min(1),
  }),
  proxy: z.object({
    /** Peers whose `clientIpHeader` is believed (the CDN in front of the site). */
    cloudflareRanges: z.array(z.string().regex(/^[0-9a-f:.]+\/\d{1,3}$/i)).min(1),
    clientIpHeader: z.string().regex(/^[a-z0-9-]+$/),
  }),
  /** The watcher (PRD 4.8): polling, subscription limits, webhook delivery and alert thresholds. */
  watch: z.object({
    pollMs: positiveInt,
    /** A5/A6 (market-wide) checks run on this slower period. */
    marketPollMs: positiveInt,
    /** Most blocks read in one tick while catching up. */
    maxBlocksPerTick: positiveInt,
    /** Watched addresses OR-ed into one eth_getLogs topic filter. */
    addressesPerLogFilter: positiveInt,
    blockReadConcurrency: positiveInt,
    subscriptionsPerIpPerDay: positiveInt,
    maxSubscriptions: positiveInt,
    feedItems: positiveInt,
    retentionDays: positiveInt,
    webhook: z.object({
      attempts: positiveInt,
      timeoutMs: positiveInt,
      /** Wait before retry n (index 0 = before the 2nd attempt). */
      retryAfterMs: z.array(positiveInt),
      ports: z.array(z.number().int().min(1).max(65535)).min(1),
    }),
    oracleDevBps: positiveInt,
    oracleMaxAgeSeconds: positiveInt,
    /** A3: QIELend health below this (or any shortfall) for a watched address. */
    lendHealthMin: z.number().gt(1),
    /** Most watched addresses read for A3 in one market check (the rest wait for the next one). */
    lendAccountsPerCheck: positiveInt,
    dexProbeWei: z.string().regex(/^[0-9]+$/),
    dexQuoteToken: z.string(),
    heartbeatFile: z.string().min(1),
    heartbeatMaxAgeSeconds: positiveInt,
    /** A4: most balanceOf reads (watched address x token whose verdict got worse) in one market check. */
    holdingReadsPerCheck: positiveInt,
  }),
  /** GET /v1/status (PRD 4.11): one reading shared by every request for `cacheSeconds`. */
  status: z.object({
    cacheSeconds: positiveInt,
    rpcTimeoutMs: positiveInt,
  }),
  /** On-chain attestations (J7): how often the API reads new Attested events, and the attester balance the daily run needs. */
  attest: z.object({
    refreshSeconds: positiveInt,
    /** After a failed read of the Attested events, the next try comes this much later (not refreshSeconds). */
    retrySeconds: positiveInt,
    /** Below this balance (QIE) the daily attestation run stops before sending and asks for funds. */
    minBalanceQie: z.string().regex(/^\d+(\.\d+)?$/),
    /** What the low-balance request asks the owner to send (QIE). */
    topUpQie: z.string().regex(/^\d+(\.\d+)?$/),
    /**
     * Keys of config/mainnet.json `tokens` the daily job attests besides the board. The board leaves out the coins it
     * prices against (WQIE and the stables), so QUSDC, the home page's first token to check, is named here (ADR 0061).
     */
    alsoAttest: z.array(z.string().min(1)).default([]),
    /** How often the daily job asks for one token report before it gives up, and the pause between two tries. */
    reportTries: positiveInt.default(3),
    reportRetrySeconds: z.number().int().min(0).default(45),
    /**
     * What to do about a failed daily run, by the `error` code of the API answer; `_default` covers every other cause.
     * Besides the API's codes: `unreachable` (no HTTP answer) and `chain_mismatch` (the RPC check before the run).
     */
    failHints: z.record(z.string().regex(/^[a-z_]+$/), z.string().min(1)).default({}),
  }),
  /** GET /v1/stats (PRD 4.11, K16): real use only. */
  stats: z.object({
    cacheSeconds: positiveInt,
    /** Days shown per counter on the page. */
    days: positiveInt,
    /** "METHOD /route" (the Fastify route pattern, or a path prefix ending in `*`) → counter name; answers below 400 count. */
    count: z.record(z.string().regex(/^(GET|POST|DELETE) \/\S*$/), z.string().regex(/^[a-zA-Z]+$/)),
    /** Requests from these ranges (the host, containers, test runs) are internal and never counted. */
    internalRanges: z.array(z.string().regex(/^[0-9a-f:.]+\/\d{1,3}$/i)),
    /** A request carrying this header is internal (smoke tests and the uptime check send it). */
    internalHeader: z.string().regex(/^[a-z0-9-]+$/),
    /** Block span of one eth_getLogs call when counting GuardedSwap events. */
    logChunkBlocks: positiveInt,
    /**
     * Counted rows known not to be outside use (ADR 0036): `n` requests of counter `kind` on UTC `day`, left
     * out of the answer and listed as "Not counted". `reason` names a text under web.stats.reasons.
     */
    excluded: z
      .array(
        z.object({
          day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          kind: z.string().regex(/^[a-zA-Z]+$/),
          n: positiveInt,
          reason: z.enum(['ownTests', 'review']),
        }),
      )
      .default([]),
  }),
});

const level = z.enum(['info', 'caution', 'danger']);
/** config/share.json: the link preview card (ADR 0032). */
export const shareSchema = z.object({
  /** Public site address for absolute URLs; never taken from the Host header. */
  origin: httpsUrl.regex(/^https:\/\/[a-z0-9.-]+$/, 'expected an https origin with no path or trailing slash'),
  twitterCard: z.enum(['summary', 'summary_large_image']),
  ogLocale: z.record(z.string(), z.string().regex(/^[a-z]{2}_[A-Z]{2}$/, 'expected a locale like en_US')),
  image: z.object({
    width: positiveInt,
    height: positiveInt,
    maxKb: positiveInt,
    paths: z.record(z.string(), z.string().regex(/^\/[\w.-]+\.png$/, 'expected a PNG path at the site root')),
  }),
});

const steps = z.array(z.object({ minBps: positiveInt, level })).default([]);
const plain = z.object({ level });
const decimalString = z.string().regex(/^[0-9]+$/, 'expected a decimal integer string');
const slot = z.string().regex(/^0x[0-9a-fA-F]{64}$/, 'expected a 32-byte hex slot');

// PRD 4.5: exactly R01..R16; the object schema rejects missing ids and strict() rejects extra ones.
export const rulesSchema = z.object({
  _comment: z.string().optional(),
  rules: z.strictObject({
    R01: z.object({ level, escalatedLevel: level, unlimitedMin: decimalString }),
    R02: plain,
    R03: plain,
    R04: plain,
    R05: z.object({ level, maxRecipients: positiveInt }),
    R06: z.object({ level, maxAgeSeconds: positiveInt }),
    R07: z.object({ level, steps }),
    R08: z.object({ level, minBps: positiveInt, steps }),
    R09: z.object({ level, maxAgeSeconds: positiveInt }),
    R10: plain,
    R11: plain,
    R12: plain,
    R13: z.object({ level, functions: z.array(z.string().regex(/^\w+\([\w,[\]]*\)$/)).min(1), maxTokens: positiveInt }),
    R14: z.object({ level, slots: z.record(z.string(), slot) }),
    R15: z.object({ level, minLiquidityQie: decimalString, maxTokens: positiveInt }),
    R16: z.object({ level, maxBlocksBehind: positiveInt }),
  }),
});

export type Mainnet = z.infer<typeof mainnetSchema>;
export type Rules = z.infer<typeof rulesSchema>['rules'];
export type RuleId = keyof Rules;
export type Level = z.infer<typeof level>;
export type Limits = z.infer<typeof limitsSchema>;
export type Share = z.infer<typeof shareSchema>;
/** config/pages.json: each page's title and description before the app runs (decision 0071). */
export const pagesSchema = z.object({
  pages: z.record(
    z.string(),
    z.object({ path: z.string().min(2).nullable(), title: z.string().min(1), whole: z.boolean().optional(), description: z.string().min(1) }),
  ),
  links: z.array(z.object({ href: z.string().regex(/^(\/[a-z.]*|https:\/\/\S+)$/), label: z.string().min(1) })).min(1),
  contracts: z.array(z.object({ key: z.string().min(1), label: z.string().min(1) })),
});
export type Pages = z.infer<typeof pagesSchema>;
export interface Messages {
  [key: string]: string | Messages;
}
const messagesSchema: z.ZodType<Messages> = z.lazy(() =>
  z.record(z.string(), z.union([z.string().min(1), messagesSchema])),
);

export interface Config {
  mainnet: Mainnet;
  limits: Limits;
  share: Share;
  pages: Pages;
  rules: Rules;
  i18n: Record<string, Messages>;
  pricing: Pricing;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

/** The repository's config/ folder, unless KAWAL_CONFIG_DIR points elsewhere (the container sets it). */
export function defaultConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.KAWAL_CONFIG_DIR) return resolve(env.KAWAL_CONFIG_DIR);
  return resolve(dirname(fileURLToPath(import.meta.url)), '../../../config');
}

function readJson<T>(file: string, schema: z.ZodType<T>): T {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new ConfigError(`${file}: ${(err as Error).message}`);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new ConfigError(`${file}: ${issues.join('; ')}`);
  }
  return parsed.data;
}

export function loadConfig(dir: string = defaultConfigDir()): Config {
  const mainnet = readJson(join(dir, 'mainnet.json'), mainnetSchema);
  const limits = readJson(join(dir, 'limits.json'), limitsSchema);
  if (limits.pool.hardfork !== mainnet.hardfork) {
    throw new ConfigError(`limits.json pool.hardfork must match mainnet.json hardfork (${mainnet.hardfork})`);
  }
  // The token page reads KawalAttest from the first public RPC in the browser, so the CSP must let it connect there.
  // A loopback fork (end-to-end runs) is never served to a browser, so it needs no entry.
  const rpcOrigin = new URL(mainnet.rpc[0] ?? '').origin;
  const connect = /(?:^|;)\s*connect-src([^;]*)/.exec(limits.web.contentSecurityPolicy)?.[1]?.trim().split(/\s+/) ?? [];
  if (!rpcOrigin.startsWith('http://127.0.0.1') && !connect.includes(rpcOrigin)) {
    throw new ConfigError(`limits.json web.contentSecurityPolicy connect-src must allow ${rpcOrigin} (mainnet.json rpc[0])`);
  }
  for (const s of mainnet.stables) {
    if (!mainnet.tokens[s]) throw new ConfigError(`mainnet.json stables: unknown token key "${s}"`);
  }
  const rules = readJson(join(dir, 'rules.json'), rulesSchema).rules;
  const i18nDir = join(dir, 'i18n');
  const i18n: Record<string, Messages> = {};
  for (const f of readdirSync(i18nDir).filter((n) => n.endsWith('.json')).sort()) {
    i18n[f.slice(0, -'.json'.length)] = readJson(join(i18nDir, f), messagesSchema);
  }
  if (!i18n.en) throw new ConfigError(`${i18nDir}: en.json is required (default language)`);
  const share = readJson(join(dir, 'share.json'), shareSchema);
  for (const [field, map] of [['ogLocale', share.ogLocale], ['image.paths', share.image.paths]] as const) {
    const keys = Object.keys(map).sort().join(',');
    if (keys !== Object.keys(i18n).sort().join(',')) {
      throw new ConfigError(`share.json ${field}: needs exactly one entry per language in i18n/ (${Object.keys(i18n).sort().join(', ')}), got ${keys || 'none'}`);
    }
  }
    for (const id of Object.keys(rules)) {
    for (const part of ['title', 'detail']) {
      if (typeof (i18n.en.rules as Messages | undefined)?.[id] !== 'object' || !((i18n.en.rules as Messages)[id] as Messages)[part]) {
        throw new ConfigError(`i18n/en.json: missing rules.${id}.${part}`);
      }
    }
  }
  const pages = readJson(join(dir, 'pages.json'), pagesSchema);
  const pageProblems = pagesProblems(pages, mainnet, i18n);
  if (pageProblems.length) throw new ConfigError(pageProblems.join('; '));
  const pricing = readJson(join(dir, 'pricing.json'), pricingSchema);
  const priced = pricingProblems(pricing, mainnet.tokens, i18n.en);
  if (priced.length) throw new ConfigError(priced.join('; '));
  return { mainnet, limits, share, pages, rules, pricing, i18n };
}

/** pages.json against the rest: one catch-all page, paths that compile, known contracts, messages in every language. */
function pagesProblems(pages: Pages, mainnet: Mainnet, i18n: Record<string, Messages>): string[] {
  const out: string[] = [];
  const entries = Object.entries(pages.pages);
  if (entries.filter(([, p]) => p.path === null).length !== 1) out.push('pages.json: exactly one page needs "path": null');
  for (const [name, p] of entries) {
    try {
      if (p.path !== null) new RegExp(p.path);
    } catch {
      out.push(`pages.json ${name}: path is not a regular expression`);
    }
  }
  for (const c of pages.contracts) if (!(c.key in mainnet.kawal)) out.push(`pages.json contracts: mainnet.json kawal has no "${c.key}"`);
  const keys = [...entries.flatMap(([, p]) => [p.title, p.description]), ...pages.links.map((l) => l.label), ...pages.contracts.map((c) => c.label), 'web.page.title'];
  for (const [locale, messages] of Object.entries(i18n)) {
    for (const key of keys) {
      const found = key.split('.').reduce<string | Messages | undefined>((node, part) => (typeof node === 'object' ? node[part] : undefined), messages);
      if (typeof found !== 'string') out.push(`pages.json: i18n/${locale}.json has no message ${key}`);
    }
  }
  return out;
}
