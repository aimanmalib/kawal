// What an address is, asked of the first public QIE RPC straight from the browser, so the token page can tell a wallet
// or another contract from a token before running a token check. No viem: this runs on every token page.
//   wallet   = no contract code (eth_getCode is empty)
//   token    = code, and both decimals() and totalSupply() answer with at least one 32-byte word
//   contract = code, but it does not answer as a token (a router, a vault…)
//   null     = the RPC did not answer; the token check runs as before
import limits from '../../../../config/limits.json';
import { chain } from './chain';

export type AddressKind = 'wallet' | 'token' | 'contract';

type Answer = { ok: true; result: string } | { ok: false; reverted: boolean };

async function ask(fetchFn: typeof fetch, method: string, params: unknown[]): Promise<Answer> {
  try {
    const res = await fetchFn(chain.rpc[0]!, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(limits.web.chainReadTimeoutMs),
    });
    if (!res.ok) return { ok: false, reverted: false };
    const body = (await res.json()) as { result?: unknown; error?: unknown };
    if (typeof body.result === 'string' && /^0x[0-9a-fA-F]*$/.test(body.result)) return { ok: true, result: body.result };
    // A JSON-RPC error on eth_call is the contract refusing the call; anything else is the RPC's own trouble.
    return { ok: false, reverted: body.error !== undefined };
  } catch {
    return { ok: false, reverted: false };
  }
}

const DECIMALS = '0x313ce567';
const TOTAL_SUPPLY = '0x18160ddd';
const isWord = (a: Answer) => a.ok && a.result.length >= 66;

export async function kindOf(address: string, fetchFn: typeof fetch = fetch): Promise<AddressKind | null> {
  const code = await ask(fetchFn, 'eth_getCode', [address, 'latest']);
  if (!code.ok) return null;
  if (code.result.length <= 2) return 'wallet';
  const [decimals, supply] = await Promise.all([
    ask(fetchFn, 'eth_call', [{ to: address, data: DECIMALS }, 'latest']),
    ask(fetchFn, 'eth_call', [{ to: address, data: TOTAL_SUPPLY }, 'latest']),
  ]);
  if (isWord(decimals) && isWord(supply)) return 'token';
  const answered = (a: Answer) => a.ok || a.reverted;
  return answered(decimals) && answered(supply) ? 'contract' : null;
}
