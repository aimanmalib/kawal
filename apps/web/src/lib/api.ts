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
}

export interface ApiBoardEntry {
  token: string;
  pairs: string[];
  fixture: boolean;
  report: { verdict: 1 | 2 | 3; verdictLabel: string; maxTaxBps: number | null; block: number; symbol: string | null; sellable: boolean | null } | null;
}

export interface ApiBoard {
  builtAt: number;
  tokens: ApiBoardEntry[];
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
