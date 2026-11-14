// Facts the rules need beyond the preview, read from the fork at block N (the state before the
// transaction) and from the explorer. Every read fails soft: an unknown fact never fires a rule.
import { getAddress, parseAbi, toFunctionSelector, zeroAddress, type Hex } from 'viem';
import type { Mainnet, Rules } from '../config.js';
import { v2FactoryAbi, v2PairAbi } from '../engine/abi.js';
import type { Chain } from '../engine/chain.js';
import type { ContractInfo } from '../engine/explorer.js';
import type { Preview } from '../engine/preview.js';
import type { RuleFacts } from './types.js';

export interface ContractSource {
  get(address: string): Promise<ContractInfo | null>;
  createdAt?(address: string): Promise<number | null>;
}

const ownerAbi = parseAbi(['function owner() view returns (address)']);
const lc = (a: string) => a.toLowerCase();

export async function gatherFacts(
  chain: Chain,
  p: Preview,
  value: bigint,
  m: Mainnet,
  rules: Rules,
  tag: Hex,
  nowSeconds: number,
  source?: ContractSource,
): Promise<RuleFacts> {
  const [target, recipients, ownerPowers, liquidity] = await Promise.all([
    readTarget(chain, p, rules, tag, source),
    readRecipients(chain, p, rules, tag),
    readOwnerPowers(chain, p, rules, tag),
    readLiquidity(chain, p, m, rules, tag),
  ]);
  return { nowSeconds, value, target, recipients, ownerPowers, liquidity };
}

async function readTarget(chain: Chain, p: Preview, rules: Rules, tag: Hex, source?: ContractSource): Promise<RuleFacts['target']> {
  if (!p.to) return null;
  const address = p.to;
  const hasCode = (await chain.code(address, tag)) !== '0x';
  if (!hasCode) return { address, hasCode, verified: null, createdAt: null, proxyTarget: null };
  const known = p.contracts[address]?.verified;
  const [info, createdAt, slots] = await Promise.all([
    known === undefined || known === null ? source?.get(address).catch(() => null) : Promise.resolve({ verified: known }),
    source?.createdAt ? source.createdAt(address).catch(() => null) : Promise.resolve(null),
    proxyTargetOf(chain, address, rules, tag),
  ]);
  return { address, hasCode, verified: info?.verified ?? null, createdAt: createdAt ?? null, proxyTarget: slots };
}

/** Implementation or beacon address in an EIP-1967 slot at `tag` (R14), or null. */
export async function proxyTargetOf(chain: Chain, address: string, rules: Rules, tag: Hex): Promise<string | null> {
  const slots = await Promise.all(
    Object.values(rules.R14.slots).map((s) => chain.call<Hex>('eth_getStorageAt', [address, s, tag]).catch(() => null)),
  );
  const filled = slots.find((v) => v && BigInt(v) !== 0n);
  return filled ? lc(getAddress(`0x${filled.slice(-40)}`)) : null;
}

/** Who receives QIE or tokens from the sender in this preview. */
function recipientsOf(p: Preview): string[] {
  const seen = new Set<string>();
  for (const n of p.native) if (n.address !== p.from && BigInt(n.delta) > 0n) seen.add(n.address);
  for (const e of p.events) {
    if (e.name !== 'Transfer' || !e.args || lc(String(e.args.from)) !== p.from) continue;
    const to = lc(String(e.args.to));
    if (to !== zeroAddress && to !== p.from) seen.add(to);
  }
  return [...seen];
}

async function readRecipients(chain: Chain, p: Preview, rules: Rules, tag: Hex): Promise<RuleFacts['recipients']> {
  return Promise.all(
    recipientsOf(p)
      .slice(0, rules.R05.maxRecipients)
      .map(async (address) => {
        const [nonce, code, balance] = await Promise.all([
          chain.call<string>('eth_getTransactionCount', [address, tag]),
          chain.code(address, tag),
          chain.balance(address, tag),
        ]);
        return { address, nonce: Number(BigInt(nonce)), hasCode: code !== '0x', balance };
      }),
  );
}

/** Tokens the preview moved or approved, target first when it is one of them. */
function tokensOf(p: Preview): string[] {
  const set = new Set<string>([...p.tokens.map((t) => t.token), ...p.approvals.map((a) => a.token)]);
  return [...set].sort((a, b) => (a === p.to ? -1 : b === p.to ? 1 : a.localeCompare(b)));
}

async function readOwnerPowers(chain: Chain, p: Preview, rules: Rules, tag: Hex): Promise<RuleFacts['ownerPowers']> {
  const rows = await Promise.all(
    tokensOf(p)
      .slice(0, rules.R13.maxTokens)
      .map(async (token) => {
        const r = await ownerPowersOf(chain, token, rules, tag);
        return r.owner && r.functions.length ? { token, owner: r.owner, functions: r.functions } : null;
      }),
  );
  return rows.filter((r): r is NonNullable<typeof r> => r !== null);
}

/** `owner()` (null when absent or zero) and the R13 owner-power functions whose selector the code pushes. */
export async function ownerPowersOf(chain: Chain, token: string, rules: Rules, tag: Hex): Promise<{ owner: string | null; functions: string[] }> {
  const [code, owner] = await Promise.all([chain.code(token, tag), chain.read<string>(token, ownerAbi, 'owner', [], tag)]);
  const body = code.toLowerCase();
  const functions = rules.R13.functions.filter((sig) => body.includes(`63${toFunctionSelector(`function ${sig}`).slice(2)}`));
  return { owner: owner && owner !== zeroAddress ? lc(owner) : null, functions };
}

async function readLiquidity(chain: Chain, p: Preview, m: Mainnet, rules: Rules, tag: Hex): Promise<RuleFacts['liquidity']> {
  const wqie = m.tokens.wqie ? lc(m.tokens.wqie.address) : null;
  if (!wqie) return [];
  const quotes = [{ token: wqie, toQie: (r: bigint) => r }];
  const usdc = m.stables.map((k) => m.tokens[k]!).find((t) => t);
  if (usdc && p.usd.qie && p.usd.qie.price > 0) {
    // Stable reserve → QIE at the oracle price (8-decimal fixed point keeps it in integers).
    const qiePrice = BigInt(Math.round(p.usd.qie.price * 1e8));
    const scale = 10n ** BigInt(18 - usdc.decimals);
    quotes.push({ token: lc(usdc.address), toQie: (r: bigint) => (r * scale * 100_000_000n) / qiePrice });
  }
  const tokens = p.tokens.map((t) => t.token).filter((t) => t !== wqie).slice(0, rules.R15.maxTokens);
  return Promise.all(
    tokens.map(async (token) => {
      for (const q of quotes) {
        if (q.token === token) continue;
        const pair = await chain.read<string>(m.qiedex.factory, v2FactoryAbi, 'getPair', [token, q.token], tag);
        if (!pair || pair === zeroAddress) continue;
        const [token0, reserves] = await Promise.all([
          chain.read<string>(pair, v2PairAbi, 'token0', [], tag),
          chain.read<readonly [bigint, bigint, number]>(pair, v2PairAbi, 'getReserves', [], tag),
        ]);
        if (!token0 || !reserves) continue;
        const quoteReserve = lc(token0) === q.token ? reserves[0] : reserves[1];
        return { token, pair: lc(pair), qieWei: 2n * q.toQie(quoteReserve) };
      }
      return { token, pair: null, qieWei: 0n };
    }),
  );
}
