// Minimal JSON-RPC client used to drive local anvil processes. Only the engine calls it, with fixed method names.

export type RpcCall = (url: string, method: string, params: unknown[], timeoutMs: number) => Promise<unknown>;

export class RpcError extends Error {
  override name = 'RpcError';
  constructor(
    message: string,
    readonly code?: number,
    readonly data?: string,
  ) {
    super(message);
  }
}

let nextId = 1;

export const httpRpc: RpcCall = async (url, method, params, timeoutMs) => {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new RpcError(`${method}: HTTP ${res.status}`);
  const body = (await res.json()) as { result?: unknown; error?: { code?: number; message?: string; data?: unknown } };
  if (body.error) {
    const data = typeof body.error.data === 'string' ? body.error.data : undefined;
    throw new RpcError(`${method}: ${body.error.message ?? 'error'}`, body.error.code, data);
  }
  return body.result;
};
