// Loads one API answer for the current language. An answer is kept with the request it belongs to, so a
// change of page or language shows "loading" until its own answer lands; late answers are dropped.
import { useEffect, useState } from 'react';
import { ApiError } from './api';

export type Loaded<T> = { kind: 'loading' } | { kind: 'done'; data: T } | { kind: 'error'; status: number; msg: string };

export function useFetch<T>(load: (lang: string) => Promise<T>, lang: string, key: string): Loaded<T> {
  const id = lang + '|' + key;
  const [held, setHeld] = useState<{ id: string; value: Loaded<T> } | null>(null);
  useEffect(() => {
    let live = true;
    load(lang).then(
      (data) => live && setHeld({ id, value: { kind: 'done', data } }),
      (err: unknown) =>
        live && setHeld({ id, value: { kind: 'error', status: err instanceof ApiError ? err.status : 0, msg: err instanceof Error ? err.message : '' } }),
    );
    return () => {
      live = false;
    };
    // `load` is rebuilt every render by callers; `id` names what it loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return held && held.id === id ? held.value : { kind: 'loading' };
}
