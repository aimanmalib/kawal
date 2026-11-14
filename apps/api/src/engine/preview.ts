// Shapes of a preview answer (PRD 4.4). Amounts are decimal strings (wei or token base units); `block` is
// the fork block every "before" value was read at.
import type { Warning } from '../rules/types.js';
import type { UsdView } from './usd.js';

export interface NativeChange {
  address: string;
  before: string;
  after: string;
  delta: string;
  /** Gas paid by the sender, already inside `delta` (sender row only). */
  gasCost?: string;
}

export interface TokenChange {
  token: string;
  symbol: string | null;
  decimals: number | null;
  before: string;
  after: string;
  /** Change in balanceOf(from). */
  delta: string;
  /** Net amount the Transfer logs say moved to/from `from`. */
  logDelta: string;
  /** delta − logDelta; non-zero means a transfer tax, rebase or misreporting token. */
  difference: string;
}

export interface NftChange {
  token: string;
  tokenId: string;
  direction: 'in' | 'out';
}

export interface ApprovalChange {
  token: string;
  kind: 'erc20' | 'erc721' | 'operator';
  spender: string;
  amount: string | null;
  unlimited: boolean;
  approved: boolean;
  spenderHasCode: boolean;
  spenderVerified: boolean | null;
}

export interface CallFrame {
  depth: number;
  type: string;
  from: string;
  to: string | null;
  value: string;
  gasUsed: string;
  selector: string | null;
  function: string | null;
  error: string | null;
}

export interface EventEntry {
  address: string;
  name: string | null;
  args: Record<string, unknown> | null;
  topics?: string[];
  data?: string;
}

export interface Preview {
  mode: 'fork' | 'limited';
  chainId: number;
  block: number;
  from: string;
  to: string | null;
  assumeFunded: boolean;
  success: boolean;
  revertReason: string | null;
  gasUsed: string | null;
  gasPrice: string | null;
  native: NativeChange[];
  tokens: TokenChange[];
  nfts: NftChange[];
  approvals: ApprovalChange[];
  calls: CallFrame[];
  events: EventEntry[];
  /** Filled by the rules engine (config/rules.json). */
  warnings: Warning[];
  names: Record<string, string>;
  usd: UsdView;
  /** Contracts the preview touched and whether the explorer has verified source (null = unknown). */
  contracts: Record<string, { verified: boolean | null; name: string | null }>;
}

export interface SimulateRequest {
  from: string;
  to: string | null;
  data: string;
  value: bigint;
  gas?: bigint;
  assumeFunded: boolean;
}
