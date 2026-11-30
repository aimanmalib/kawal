// Response shapes of the Kawal API that the SDK relies on. Amounts are decimal strings in base units.
// Each shape is open (`[key: string]: unknown`): the API may add fields without breaking callers.

export type Level = 'info' | 'caution' | 'danger';

/** A transaction as a wallet would send it; `value` in wei (bigint, decimal or hex string). */
export interface TxRequest {
  from: string;
  to?: string | null;
  data?: string;
  value?: bigint | string | number;
  gas?: bigint | string | number;
}

export interface PreviewWarning {
  id: string;
  level: Level;
  subject: string | null;
  title: string;
  detail: string;
  [key: string]: unknown;
}

export interface PreviewTokenChange {
  token: string;
  symbol: string | null;
  decimals: number | null;
  delta: string;
  [key: string]: unknown;
}

export interface Preview {
  mode: 'fork' | 'limited';
  chainId: number;
  block: number;
  from: string;
  to: string | null;
  success: boolean;
  revertReason: string | null;
  native: { address: string; delta: string; [key: string]: unknown }[];
  tokens: PreviewTokenChange[];
  approvals: { token: string; spender: string; unlimited: boolean; approved: boolean; [key: string]: unknown }[];
  warnings: PreviewWarning[];
  [key: string]: unknown;
}

/** A leg of the token check's trial buy, transfer and sell; `taxBps` null where nothing was measured. */
export interface TokenLeg {
  ok?: boolean;
  taxBps?: number | null;
  [key: string]: unknown;
}

/** Verdict 1 = sold back normally, 2 = something to look at, 3 = selling failed or the tax is severe. */
export interface TokenReport {
  token: string;
  verdict: 1 | 2 | 3;
  block: number;
  reportHash: string;
  /** The verdict and each reason worded in the language asked for. */
  verdictLabel?: string;
  reasons?: { code: string; text?: string; [key: string]: unknown }[];
  trip?: { buy?: TokenLeg | null; transfer?: TokenLeg | null; sell?: TokenLeg | null; [key: string]: unknown } | null;
  facts?: { symbol?: string | null; name?: string | null; [key: string]: unknown } | null;
  /** The latest verdict Kawal's attester published on chain for this token, when there is one. */
  attestation?: { block?: number; [key: string]: unknown } | null;
  [key: string]: unknown;
}

export interface GuardedSwapRequest {
  from: string;
  tokenOut: string;
  /** QIE to spend, in wei. */
  amountIn: bigint | string;
}

export interface GuardedSwapQuote {
  /** Transaction to sign: a KawalRouter call whose limits enforce what the preview showed. */
  tx: { to: string; data: string; value: string; [key: string]: unknown };
  /** Set when the caller must confirm something before signing, e.g. "oracle-deviation". */
  ack?: string | null;
  preview: Preview;
  [key: string]: unknown;
}

export type ApiAnswer = Record<string, unknown>;
