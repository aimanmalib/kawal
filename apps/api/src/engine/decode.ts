// Turns calldata, logs and revert data into names and arguments. Order: the contract's own ABI from the
// explorer (when verified), then built-in ABIs, then the common-signature map. Unknown data stays raw hex.
import {
  decodeErrorResult,
  decodeEventLog,
  decodeFunctionData,
  getAddress,
  type Abi,
  type Hex,
} from 'viem';
import { builtinAbis, commonSignatures, errorAbi } from './abi.js';

export interface DecodedCall {
  name: string;
  args: unknown[];
}
export interface DecodedEvent {
  name: string;
  args: Record<string, unknown>;
}
export interface RawLog {
  address: string;
  topics: string[];
  data: string;
}

/** BigInt is not JSON; every decoded value is turned into strings, arrays and plain objects. */
export function toJsonSafe(v: unknown): unknown {
  if (typeof v === 'bigint') return v.toString();
  if (Array.isArray(v)) return v.map(toJsonSafe);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, toJsonSafe(x)]));
  }
  return v;
}

function candidates(own?: Abi | null): Abi[] {
  return own ? [own, ...builtinAbis, commonSignatures] : [...builtinAbis, commonSignatures];
}

export function decodeCall(data: string | undefined, own?: Abi | null): DecodedCall | null {
  if (!data || data.length < 10) return null;
  for (const abi of candidates(own)) {
    try {
      const r = decodeFunctionData({ abi, data: data as Hex });
      return { name: r.functionName, args: (toJsonSafe(r.args ?? []) as unknown[]) ?? [] };
    } catch {
      // try the next ABI
    }
  }
  return null;
}

export function decodeLog(log: RawLog, own?: Abi | null): DecodedEvent | null {
  if (log.topics.length === 0) return null;
  for (const abi of candidates(own)) {
    try {
      const r = decodeEventLog({ abi, topics: log.topics as [Hex, ...Hex[]], data: log.data as Hex, strict: true });
      const args = Array.isArray(r.args) ? Object.fromEntries(r.args.map((a, i) => [String(i), a])) : r.args;
      return { name: r.eventName ?? 'unknown', args: toJsonSafe(args) as Record<string, unknown> };
    } catch {
      // try the next ABI
    }
  }
  return null;
}

/** Human-readable revert reason: Error(string), Panic(code), a custom error from the contract ABI, or raw hex. */
export function decodeRevert(output: string | undefined, own?: Abi | null): string | null {
  if (!output || output === '0x') return null;
  for (const abi of own ? [errorAbi, own] : [errorAbi]) {
    try {
      const r = decodeErrorResult({ abi, data: output as Hex });
      if (r.errorName === 'Error') return String(r.args?.[0] ?? '');
      if (r.errorName === 'Panic') return `Panic(0x${(r.args?.[0] as bigint).toString(16)})`;
      const args = (toJsonSafe(r.args ?? []) as unknown[]).map(String).join(', ');
      return `${r.errorName}(${args})`;
    } catch {
      // try the next ABI
    }
  }
  return output.length > 2 + 8 * 2 * 32 ? `${output.slice(0, 2 + 8 * 2 * 32)}…` : output;
}

export const lower = (a: string) => a.toLowerCase();
export const checksum = (a: string) => getAddress(a);
