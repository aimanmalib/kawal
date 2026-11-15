// /v1/swap/config, asked once per page load and shared by the header link and the /swap page. A 404 means
// the router is not on mainnet yet (or swaps are closed in config): the link stays hidden.
import { useEffect, useState } from 'react';
import { ApiError, swapConfig, type ApiSwapConfig } from './api';

export type SwapAvailability = { kind: 'loading' } | { kind: 'open'; config: ApiSwapConfig } | { kind: 'closed' } | { kind: 'error' };

let shared: Promise<SwapAvailability> | null = null;

function load(lang: string): Promise<SwapAvailability> {
  shared ??= swapConfig(lang).then(
    (config): SwapAvailability => ({ kind: 'open', config }),
    (err: unknown): SwapAvailability => {
      shared = null; // ask again next time; only a 404 is a firm "closed"
      return err instanceof ApiError && err.status === 404 ? { kind: 'closed' } : { kind: 'error' };
    },
  );
  return shared;
}

export function useSwapConfig(lang: string): SwapAvailability {
  const [state, setState] = useState<SwapAvailability>({ kind: 'loading' });
  useEffect(() => {
    let live = true;
    void load(lang).then((s) => live && setState(s));
    return () => {
      live = false;
    };
  }, [lang]);
  return state;
}
