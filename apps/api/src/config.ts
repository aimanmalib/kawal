// Loads and validates config/*.json. Code reads these values; it never holds them.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'expected a 20-byte hex address');
const nullableAddress = address.nullable();
const httpsUrl = z.url({ protocol: /^https$/ });

const token = z.object({ address, symbol: z.string().min(1), decimals: z.number().int().min(0).max(36) });

export const mainnetSchema = z.object({
  chainId: z.literal(1990),
  name: z.string(),
  nativeCurrency: z.object({ name: z.string(), symbol: z.string(), decimals: z.literal(18) }),
  hardfork: z.literal('shanghai'),
  blockTimeSeconds: z.number().positive(),
  rpc: z.array(httpsUrl).min(1),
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
  names: z.object({ registry: address, tld: z.string(), displayOnly: z.literal(true) }),
  absentCanonical: z.record(z.string(), address),
  attesters: z.record(z.string(), address),
  kawal: z.object({
    router: nullableAddress,
    attest: nullableAddress,
    lens: nullableAddress,
    fixtures: z.record(z.string(), nullableAddress),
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
    maxRestarts: z.number().int().min(0),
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
});

export type Mainnet = z.infer<typeof mainnetSchema>;
export type Limits = z.infer<typeof limitsSchema>;
export interface Messages {
  [key: string]: string | Messages;
}
const messagesSchema: z.ZodType<Messages> = z.lazy(() =>
  z.record(z.string(), z.union([z.string().min(1), messagesSchema])),
);

export interface Config {
  mainnet: Mainnet;
  limits: Limits;
  i18n: Record<string, Messages>;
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
  for (const s of mainnet.stables) {
    if (!mainnet.tokens[s]) throw new ConfigError(`mainnet.json stables: unknown token key "${s}"`);
  }
  const i18nDir = join(dir, 'i18n');
  const i18n: Record<string, Messages> = {};
  for (const f of readdirSync(i18nDir).filter((n) => n.endsWith('.json')).sort()) {
    i18n[f.slice(0, -'.json'.length)] = readJson(join(i18nDir, f), messagesSchema);
  }
  if (!i18n.en) throw new ConfigError(`${i18nDir}: en.json is required (default language)`);
  return { mainnet, limits, i18n };
}
