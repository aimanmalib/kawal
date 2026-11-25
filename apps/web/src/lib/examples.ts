// The three ready-to-click examples on the home page, built from addresses in config/mainnet.json.
import mainnet from '../../../../config/mainnet.json';

const MAX = 'f'.repeat(64);
const word = (addr: string) => addr.slice(2).toLowerCase().padStart(64, '0');

export interface Example {
  key: 'approve' | 'token' | 'board';
  href: string;
}

export function examples(): Example[] {
  const qusdc = mainnet.tokens.qusdc.address;
  const router = mainnet.qiedex.router;
  // approve(router, max uint256) from the project's demo wallet: shows the unlimited-approval warning.
  const data = '0x095ea7b3' + word(router) + MAX;
  const from = mainnet.attesters.kawal;
  // run=1: /tx runs the preview once as it opens, so a judge sees the answer without a second click.
  const tx = new URLSearchParams({ from, to: qusdc, data, value: '0', run: '1' });
  return [
    { key: 'approve', href: '/tx?' + tx.toString() },
    { key: 'token', href: '/token/' + qusdc },
    { key: 'board', href: '/tokens' },
  ];
}
