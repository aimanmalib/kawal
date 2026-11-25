// Pure readers for the evidence files that scripts/deploy-contracts.sh, scripts/attest-tokens.sh and
// scripts/swap-mainnet.sh write.
// scripts/measure-mainnet.ts turns their counts into a section of docs/MEASURED.md.

export interface SwapCounts {
  /** KawalRouter.buy transactions in the Evidence.s.sol table. */
  buys: number;
  /** Of those, mined with status success. */
  through: number;
  /** Of those, mined as reverts (refused by the router). */
  refused: number;
  /** Buys with the trial sale that went through ("<n> guarded buy" lines of the run log). */
  guarded: number;
  /** Transaction hashes of the refused buys, in table order. */
  refusedTx: string[];
}

export interface AttestCounts {
  date: string;
  attest: string;
  /** Rows of the verdict table; must equal the "Tokens attested" line. */
  tokens: number;
  batches: number;
  firstBlock: number;
  lastBlock: number;
}

/** The lines of `## <title>` up to the next `## ` heading. */
function sectionLines(text: string, title: string): string[] {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.trim() === `## ${title}`);
  if (start < 0) throw new Error(`section "## ${title}" not found`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return end < 0 ? rest : rest.slice(0, end);
}

const cells = (line: string): string[] => line.split('|').slice(1, -1).map((c) => c.trim());

export function swapCounts(mainnetMd: string): SwapCounts {
  const lines = sectionLines(mainnetMd, 'Evidence.s.sol');
  const buys = lines.map(cells).filter((c) => c.length >= 4 && c[1] === 'KawalRouter.buy');
  if (buys.length === 0) throw new Error('no KawalRouter.buy rows in the Evidence.s.sol table');
  const refused = buys.filter((c) => c[3]!.startsWith('reverted'));
  return {
    buys: buys.length,
    through: buys.filter((c) => c[3] === 'success').length,
    refused: refused.length,
    guarded: lines.filter((l) => /^\d+ guarded buy /.test(l)).length,
    refusedTx: refused.map((c) => c[2]!.replace(/`/g, '')),
  };
}

export function attestCounts(attestationsMd: string): AttestCounts {
  const pick = (re: RegExp, what: string): RegExpExecArray => {
    const m = re.exec(attestationsMd);
    if (!m) throw new Error(`${what} not found in evidence/attestations.md`);
    return m;
  };
  const date = pick(/^- Date \(UTC\): (.+)$/m, 'date')[1]!;
  const attest = pick(/^- KawalAttest: `(0x[0-9a-fA-F]{40})`/m, 'KawalAttest address')[1]!;
  const stated = pick(/^- Tokens attested: (\d+), in (\d+) batch/m, 'token count');
  const blocks = attestationsMd
    .split('\n')
    .map(cells)
    .filter((c) => c.length === 5 && /^`0x[0-9a-f]{40}`$/i.test(c[0]!))
    .map((c) => Number(c[3]));
  if (blocks.length !== Number(stated[1])) {
    throw new Error(`evidence/attestations.md states ${stated[1]} tokens but its table has ${blocks.length} rows`);
  }
  return {
    date,
    attest,
    tokens: blocks.length,
    batches: Number(stated[2]),
    firstBlock: Math.min(...blocks),
    lastBlock: Math.max(...blocks),
  };
}

export interface RouterSwapRows {
  /** Rows of the swap table in evidence/swaps.md: one guarded swap each, sent to KawalRouter. */
  sent: number;
  /** Of those, mined with status success. */
  through: number;
}

/** Counts the guarded swaps of evidence/swaps.md by their Status column. */
export function routerSwapRows(swapsMd: string): RouterSwapRows {
  const table = swapsMd.split('\n').filter((l) => l.startsWith('|')).map(cells);
  const head = table[0];
  const status = head ? head.indexOf('Status') : -1;
  if (status < 0) throw new Error('evidence/swaps.md has no table with a Status column');
  const rows = table.filter((c) => /^\d+$/.test(c[0] ?? ''));
  if (rows.length === 0) throw new Error('no swap rows in evidence/swaps.md');
  return { sent: rows.length, through: rows.filter((c) => c[status] === 'success').length };
}
