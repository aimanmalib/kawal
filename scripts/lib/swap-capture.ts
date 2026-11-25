// Shared by scripts/render-gallery.ts and scripts/capture-video.ts: asks the live /swap page for a quote
// as the project's demo wallet, through a stand-in wallet that only reports an address and a chain id.
// The stand-in refuses every other request, so a capture can ask for quotes but never sign or send anything.
import type { BrowserContext, Page } from '@playwright/test';

export const readOnlyWallet = (account: string, chainId: string) => `(() => {
  const provider = {
    async request({ method }) {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [${JSON.stringify(account)}];
      if (method === 'eth_chainId') return ${JSON.stringify(chainId)};
      throw Object.assign(new Error('read-only capture wallet: ' + method), { code: 4200 });
    },
  };
  const info = { uuid: 'kawal-gallery', name: 'Gallery wallet', icon: '', rdns: 'kawal.gallery' };
  window.addEventListener('eip6963:requestProvider', () => {
    window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
  });
})();`;

/** Marks every /v1 request as internal (K16) and installs the read-only wallet for `account` on `chainId`. */
export async function prepareSwapContext(ctx: BrowserContext, account: string, chainId: number) {
  await ctx.route('**/v1/**', (route) => route.continue({ headers: { ...route.request().headers(), 'x-kawal-internal': '1' } }));
  await ctx.addInitScript(readOnlyWallet(account, '0x' + chainId.toString(16)));
}

export type QuoteRequest = {
  web: string;
  token: string;
  /** A listed token is picked from the menu; any other address goes in the custom field. */
  listed: boolean;
  amount: string;
  /** Test id that appears once the answer is shown: `swap-expect` for a quote, `swap-refusal` for a refusal. */
  wait: string;
  /** Page language (default English) and the wallet button's label in it. */
  lang?: string;
  connectLabel?: string;
};

/** Opens /swap, connects, asks for one quote and leaves the page with the answer on screen. */
export async function quote(page: Page, q: QuoteRequest) {
  await page.goto(`${q.web}/swap?lang=${q.lang ?? 'en'}`);
  await page.locator('#swap-token').waitFor({ timeout: 60_000 });
  const connect = page.getByRole('button', { name: q.connectLabel ?? 'Connect', exact: true }).last();
  if (await connect.isVisible()) await connect.click();
  if (q.listed) {
    const value = await page
      .locator('#swap-token option')
      .evaluateAll((os, a) => (os as HTMLOptionElement[]).find((o) => o.value.toLowerCase() === a)?.value, q.token.toLowerCase());
    if (!value) throw new Error(`${q.token} is not listed on /swap`);
    await page.locator('#swap-token').selectOption(value);
  } else {
    await page.locator('#swap-token').selectOption('other');
    await page.locator('#swap-custom').fill(q.token);
  }
  await page.locator('#swap-amount').fill(q.amount);
  await page.getByTestId('swap-quote-btn').click();
  await page.getByTestId(q.wait).waitFor({ timeout: 90_000 });
  const ack = page.getByTestId('swap-ack'); // only shown when the quote needs an oracle acknowledgement
  if (await ack.count()) await ack.check();
  await page.waitForLoadState('networkidle').catch(() => undefined);
}
