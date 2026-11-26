// "Read it on chain" (token page): asks the first public QIE RPC for KawalAttest.latest(attester, token) straight
// from the browser, without the Kawal API, and compares the answer with the attestation Kawal says it wrote.
// Address and ABI come from the registry kawal-sdk ships; the RPC and the timeout from config/. This module is
// loaded only when the button is pressed, so viem stays out of the first page's bundle.
import { decodeFunctionResult, encodeFunctionData, type Hex } from 'viem';
import limits from '../../../../config/limits.json';
import { addresses, kawalAttestAbi } from '../../../../packages/sdk/src/registry/generated';
import { chain } from './chain';

export interface ChainVerdict {
  /** 0 = nothing attested by this attester for this token; 1–3 as in the report. */
  verdict: number;
  /** Block of the check the verdict came from. */
  atBlock: number;
  /** Unix time the attestation was written. */
  atTime: number;
  reportHash: string;
}

/** What Kawal's API says it attested for the token (null = nothing yet). */
export interface KawalAttested {
  verdict: number;
  reportBlock: number;
  reportHash: string;
}

export type Agreement = 'matches' | 'differs' | 'none';

export const chainRead = {
  rpc: chain.rpc[0]!,
  contract: addresses.kawal.attest,
  attester: addresses.kawal.attester,
};

export function latestCallData(token: string): Hex {
  return encodeFunctionData({ abi: kawalAttestAbi, functionName: 'latest', args: [chainRead.attester, token as Hex] });
}

/** Decodes the eth_call result of latest(); throws on anything that is not one Attestation tuple. */
export function parseLatest(result: string): ChainVerdict {
  if (!/^0x[0-9a-fA-F]*$/.test(result)) throw new Error('not hex');
  const a = decodeFunctionResult({ abi: kawalAttestAbi, functionName: 'latest', data: result as Hex });
  return { verdict: a.verdict, atBlock: Number(a.atBlock), atTime: Number(a.atTime), reportHash: a.reportHash };
}

/** Same verdict, check block and report hash as Kawal's record = matches; nothing on either side = none. */
export function agreement(c: ChainVerdict, kawal: KawalAttested | null): Agreement {
  if (c.verdict === 0) return kawal ? 'differs' : 'none';
  if (!kawal) return 'differs';
  const same = c.verdict === kawal.verdict && c.atBlock === kawal.reportBlock && c.reportHash.toLowerCase() === kawal.reportHash.toLowerCase();
  return same ? 'matches' : 'differs';
}

/** One JSON-RPC eth_call to the public RPC; rejects on HTTP, RPC or decoding errors and after the configured timeout. */
export async function readLatest(token: string, fetchFn: typeof fetch = fetch): Promise<ChainVerdict> {
  const res = await fetchFn(chainRead.rpc, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: chainRead.contract, data: latestCallData(token) }, 'latest'] }),
    signal: AbortSignal.timeout(limits.web.chainReadTimeoutMs),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const body = (await res.json()) as { result?: unknown; error?: { message?: string } };
  if (typeof body.result !== 'string') throw new Error(body.error?.message ?? 'no result');
  return parseLatest(body.result);
}
