// The home box accepts an address, a transaction hash, calldata or a `.qie` name and says where it belongs.
export type Input =
  | { kind: 'address'; value: string }
  | { kind: 'hash'; value: string }
  | { kind: 'calldata'; value: string }
  | { kind: 'name'; value: string }
  | { kind: 'empty' }
  | { kind: 'unknown'; value: string };

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const HASH = /^0x[0-9a-fA-F]{64}$/;
const CALLDATA = /^0x[0-9a-fA-F]{8}(?:[0-9a-fA-F]{2})*$/;
const LABEL = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;

export function classify(raw: string, tld: string): Input {
  const value = raw.trim();
  if (!value) return { kind: 'empty' };
  if (ADDRESS.test(value)) return { kind: 'address', value };
  if (HASH.test(value)) return { kind: 'hash', value: value.toLowerCase() };
  if (CALLDATA.test(value)) return { kind: 'calldata', value };
  const name = value.toLowerCase();
  if (name.endsWith('.' + tld) && name.length <= 253 && LABEL.test(name)) return { kind: 'name', value: name };
  return { kind: 'unknown', value };
}

export const isAddress = (v: string) => ADDRESS.test(v.trim());
export const isHexData = (v: string) => /^0x([0-9a-fA-F]{2})*$/.test(v.trim());
export const isQuantity = (v: string) => /^(0x[0-9a-fA-F]{1,64}|[0-9]{1,78})$/.test(v.trim());
