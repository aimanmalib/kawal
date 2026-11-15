// `label.qie` → owner address through the name registry's read-only `domainOwnerByName(label, parent)`
// (PRD 4.2). Names are for display and lookup only; every answer also shows the full address.
import { parseAbi } from 'viem';
import type { Chain } from '../engine/chain.js';

const registryAbi = parseAbi(['function domainOwnerByName(string label, string parent) view returns (address)']);
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** The label of a one-level `label.<tld>` name, or null when the text is not one. */
export function nameLabel(text: string, tld: string): string | null {
  const name = text.trim().toLowerCase();
  const suffix = '.' + tld;
  if (!name.endsWith(suffix)) return null;
  const label = name.slice(0, -suffix.length);
  return LABEL.test(label) ? label : null;
}

/** Owner of `label.<tld>`, or null when the name is not registered (the registry reverts). */
export async function resolveName(chain: Chain, registry: string, label: string, tld: string): Promise<string | null> {
  const owner = await chain.read<string>(registry, registryAbi, 'domainOwnerByName', [label, tld], 'latest');
  return owner && !/^0x0{40}$/i.test(owner) ? owner.toLowerCase() : null;
}
