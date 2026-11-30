// A small history router: the app has a handful of fixed paths, so no routing library is needed.
import { useEffect, useState } from 'react';

export type Route =
  | { page: 'home' }
  | { page: 'tx' }
  | { page: 'txRecord'; hash: string }
  | { page: 'token'; address: string }
  | { page: 'tokens' }
  | { page: 'swap' }
  | { page: 'approvals'; owner: string | null }
  | { page: 'lend'; owner: string | null }
  | { page: 'watch' }
  | { page: 'status' }
  | { page: 'stats' }
  | { page: 'docs' }
  | { page: 'judge' }
  | { page: 'pitch' }
  | { page: 'plans' }
  | { page: 'notFound' };

export function parseRoute(pathname: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return { page: 'home' };
  if (path === '/tx') return { page: 'tx' };
  if (path === '/tokens') return { page: 'tokens' };
  if (path === '/swap') return { page: 'swap' };
  if (path === '/watch') return { page: 'watch' };
  if (path === '/status') return { page: 'status' };
  if (path === '/stats') return { page: 'stats' };
  if (path === '/docs') return { page: 'docs' };
  if (path === '/judge') return { page: 'judge' };
  if (path === '/pitch') return { page: 'pitch' };
  if (path === '/plans') return { page: 'plans' };
  if (path === '/approvals') return { page: 'approvals', owner: null };
  if (path === '/lend') return { page: 'lend', owner: null };
  const owner = /^\/(approvals|lend)\/([0-9A-Za-z.-]{1,253})$/.exec(path);
  if (owner?.[2]) return { page: owner[1] as 'approvals' | 'lend', owner: owner[2] };
  const sent = /^\/tx\/(0x[0-9a-fA-F]{64})$/.exec(path);
  if (sent?.[1]) return { page: 'txRecord', hash: sent[1].toLowerCase() };
  const token = /^\/token\/(0x[0-9a-fA-F]{40})$/.exec(path);
  if (token?.[1]) return { page: 'token', address: token[1] };
  return { page: 'notFound' };
}

export function navigate(to: string): void {
  if (to === window.location.pathname + window.location.search) return;
  window.history.pushState(null, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}

export function useLocation(): { route: Route; search: URLSearchParams } {
  const read = () => ({ route: parseRoute(window.location.pathname), search: new URLSearchParams(window.location.search) });
  const [loc, setLoc] = useState(read);
  useEffect(() => {
    const on = () => setLoc(read());
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  return loc;
}
