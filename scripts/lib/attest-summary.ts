// Pure part of scripts/measure-attestations.ts: totals of KawalAttest Attested events from one attester wallet.
export interface AttestedLog {
  block: number;
  tx: string;
  subject: string;
  /** Unix seconds of the block. */
  time: number;
}

export interface AttestSummary {
  count: number;
  batches: number;
  tokens: number;
  /** UTC days (YYYY-MM-DD) with at least one attestation, oldest first, with the attestations on each. */
  days: { day: string; count: number }[];
  last: { block: number; tx: string } | null;
}

export function summarize(logs: AttestedLog[]): AttestSummary {
  const days = new Map<string, number>();
  for (const l of logs) {
    const day = new Date(l.time * 1000).toISOString().slice(0, 10);
    days.set(day, (days.get(day) ?? 0) + 1);
  }
  const last = logs.reduce<AttestedLog | null>((a, l) => (!a || l.block >= a.block ? l : a), null);
  return {
    count: logs.length,
    batches: new Set(logs.map((l) => l.tx.toLowerCase())).size,
    tokens: new Set(logs.map((l) => l.subject.toLowerCase())).size,
    days: [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, count]) => ({ day, count })),
    last: last && { block: last.block, tx: last.tx },
  };
}

/** The MEASURED lines for a summary. */
export function summaryLines(s: AttestSummary, attest: string, attester: string, head: number): string[] {
  const days = s.days.map((d) => `${d.day} (${d.count})`).join(', ') || 'none';
  return [
    `- Attestations from the attester wallet \`${attester}\` on \`KawalAttest\` (\`${attest}\`) up to block ${head}: ${s.count}, in ${s.batches} transactions, covering ${s.tokens} tokens`,
    `- UTC days with attestations (attestations that day): ${days}`,
    s.last ? `- Latest attestation: block ${s.last.block}, transaction \`${s.last.tx}\`` : '- Latest attestation: none',
  ];
}
