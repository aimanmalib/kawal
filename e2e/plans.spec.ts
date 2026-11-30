// /plans (decision 0069) against mocked API answers (e2e/fixtures/plans-*.json, kept equal to the API by its test) and
// a fake wallet: the three plans in English and Malay, the footer link next to Pitch, "not deployed" while config has
// no KawalPlans address, then with a deployed contract a payment that sends approve and subscribe with the exact
// calldata and shows both transactions and the new paid-until time; a wallet that cannot pay is told why; a wallet with
// an active plan signs one message for an API key (decision 0073) and sees the key once with a copy button. Every state
// is checked at 320 px for sideways scroll and for tap targets under 44 px.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { API_KEY, fakeWalletScript, keyMessage, mockApi, PLANS } from './mock-api';

const root = join(import.meta.dirname, '..');
const read = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const text = { en: read('config/i18n/en.json').web, ms: read('config/i18n/ms.json').web };
const pricing = read('config/pricing.json') as { plans: { id: string; price: number }[] };
const QUSDC = (read('config/mainnet.json') as { tokens: { qusdc: { address: string } } }).tokens.qusdc.address;
const ACCOUNT = '0x4ddb5933824e9b77ad213eacca9f717eda3b0030'; // the fake wallet's account
const ENDED = 1_792_065_600; // builder's paidUntil in e2e/fixtures/plans-account.json
const UNTIL = 1_798_632_000n; // 2026-12-30 12:00 UTC, the paidUntil of the Subscribed event below
// keccak256("Subscribed(address,address,uint256,uint256,uint256,uint256)") and the two function selectors.
const SUBSCRIBED = '0x1913e17d5784005a914657f9e879fcc261644776365f1d84aeb45afcb6da4864';
const APPROVE = '0x095ea7b3';
const SUBSCRIBE = '0x9ad9f658';
const word = (v: bigint | string) => (typeof v === 'bigint' ? v.toString(16) : v.slice(2).toLowerCase()).padStart(64, '0');
const shots = process.env.AUTOPILOT_BUKTI_DIR;
const shot = async (page: Page, name: string, project: string) => {
  if (shots) await page.screenshot({ path: join(shots, `kawal-plans-${project}-${name}.png`), fullPage: true });
};

/** No sideways scroll once scrolled to the foot, and no link or button in the page under 44 px tall. */
async function fitsPhone(page: Page, where: string) {
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const m = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
    small: [...document.querySelectorAll('main a, main button')]
      .filter((e) => e.getClientRects().length > 0 && e.getBoundingClientRect().height < 43.5)
      .map((e) => `${e.tagName} "${(e.textContent ?? '').trim().slice(0, 30)}" ${e.getBoundingClientRect().height}`),
  }));
  expect(m.scroll, `${where}: sideways scroll`).toBeLessThanOrEqual(m.client);
  expect(m.small, `${where}: tap targets under 44 px`).toEqual([]);
}

const sentCalls = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __walletCalls: { method: string; params?: { from: string; to: string; data: string; value: string }[] }[] }).__walletCalls
      .filter((c) => c.method === 'eth_sendTransaction')
      .map((c) => c.params![0]!),
  );

test('lists the plans in English and Malay and says payments wait for KawalPlans while it is not deployed', async ({ page }, info) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const footer = (await page.locator('.ftr-links a').allTextContents()).map((s) => s.trim());
  expect(footer.indexOf(text.en.nav.plans)).toBe(footer.indexOf(text.en.nav.pitch) + 1);
  await page.locator('.ftr').getByRole('link', { name: text.en.nav.plans, exact: true }).click();
  await expect(page).toHaveURL(/\/plans$/);

  for (const lang of ['en', 'ms'] as const) {
    if (lang === 'ms') await page.getByRole('button', { name: 'MS', exact: true }).click();
    const t = text[lang].plans;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.title);
    const cards = page.getByTestId('plan');
    await expect(cards.getByRole('heading', { level: 2 })).toHaveText(pricing.plans.map((p) => t.items[p.id].name));
    for (const p of pricing.plans.filter((x) => x.price > 0)) {
      const card = page.locator(`[data-plan="${p.id}"]`);
      await expect(card).toContainText(`${p.price} QUSDC`);
      await expect(card).toContainText(t.items[p.id].adds);
    }
    await expect(page.getByTestId('plans-closed')).toHaveText(t.closed);
    await expect(page.getByTestId('plans-facts')).toContainText(t.notDeployed);
    await expect(page.getByRole('button', { name: /QUSDC/ })).toHaveCount(0);
    await fitsPhone(page, `not deployed (${lang})`);
    await shot(page, `closed-${lang}`, info.project.name);
  }
});

test.describe('KawalPlans deployed', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(fakeWalletScript);
    await page.setViewportSize({ width: 320, height: 720 });
  });

  test('paying sends approve then subscribe with the exact calldata, then shows both transactions and the new date', async ({ page }, info) => {
    await mockApi(page, { plans: {} });
    await page.goto('/plans');
    await expect(page.getByTestId('plans-closed')).toHaveCount(0);
    await expect(page.getByTestId('plans-facts').locator('a').first()).toHaveAttribute('href', new RegExp(`/address/${PLANS}$`));
    await page.getByTestId('plans-connect').click();
    await expect(page.getByTestId('plans-current')).toHaveText(text.en.plans.items.free.name);
    await expect(page.getByTestId('plans-account')).toContainText('100');
    const builder = page.locator('[data-plan="builder"]');
    await expect(builder.getByTestId('plan-state')).toHaveAttribute('data-until', String(ENDED));
    await expect(builder.getByTestId('plan-state')).toContainText('Ended on');
    await fitsPhone(page, 'connected');

    const log = { address: PLANS, topics: [SUBSCRIBED, '0x' + word(ACCOUNT), '0x' + word(ACCOUNT), '0x' + word(1n)], data: '0x' + word(1n) + word(25_000_000n) + word(UNTIL) };
    await page.evaluate((logs) => ((window as unknown as { __receiptLogs: unknown }).__receiptLogs = logs), [log]);
    await builder.getByRole('button', { name: 'Pay 25 QUSDC for Builder' }).click();
    const paid = builder.getByTestId('plan-paid');
    await expect(paid).toBeVisible({ timeout: 20_000 });
    await expect(paid).toContainText('Paid. Builder is active until');
    await expect(paid).toContainText('2026');

    const sent = await sentCalls(page);
    expect(sent.map((s) => ({ ...s, to: s.to.toLowerCase() }))).toEqual([
      { from: ACCOUNT, to: QUSDC.toLowerCase(), data: APPROVE + word(PLANS) + word(25_000_000n), value: '0x0' },
      { from: ACCOUNT, to: PLANS, data: SUBSCRIBE + word(1n) + word(1n) + word(ACCOUNT) + word(25_000_000n), value: '0x0' },
    ]);
    // The subscribe is sent only after the approval's receipt came back.
    const order = await page.evaluate(() => (window as unknown as { __walletCalls: { method: string }[] }).__walletCalls.map((c) => c.method).filter((m) => m.startsWith('eth_sendTr') || m.startsWith('eth_getTr')));
    expect(order).toEqual(['eth_sendTransaction', 'eth_getTransactionReceipt', 'eth_sendTransaction', 'eth_getTransactionReceipt']);
    const links = builder.getByTestId('plan-step').locator('a');
    await expect(links).toHaveCount(2);
    for (const a of await links.all()) await expect(a).toHaveAttribute('href', /\/tx\/0x(ab){32}$/);
    await expect(builder.getByTestId('plan-state')).toHaveAttribute('data-until', String(UNTIL));
    await expect(builder.getByTestId('plan-state')).toContainText('Paid until');
    await expect(page.getByTestId('plans-current')).toHaveText('Builder');
    await fitsPhone(page, 'paid');
    await shot(page, 'paid', info.project.name);
  });

  test('a wallet with an active plan gets an API key: one free signature, then the key shown once with a copy button', async ({ page }, info) => {
    // A clipboard that records what the page copies (WebKit gives Playwright no clipboard permission).
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s: string) => ((window as unknown as { __copied: string }).__copied = s) } });
    });
    for (const lang of ['en', 'ms'] as const) {
      const seen = await mockApi(page, { plans: { active: { builder: Number(UNTIL) } } });
      await page.goto(`/plans?lang=${lang}`);
      await page.getByTestId('plans-connect').click();
      const t = text[lang].plans;
      await expect(page.getByTestId('plans-current')).toHaveText(t.items.builder.name);
      const box = page.getByTestId('plans-key');
      await expect(box).toContainText(t.key.lede.replace('{plan}', t.items.builder.name).replace('{n}', '10'));
      await fitsPhone(page, `key offered (${lang})`);
      await box.getByRole('button', { name: t.key.get }).click();
      await expect(box.getByTestId('plans-key-value')).toHaveText(API_KEY);
      await expect(box.getByTestId('plans-key-once')).toHaveText(t.key.once);
      await expect(box).toContainText(t.key.use.replace('{header}', 'x-kawal-key').replace(/\{date\}.*/, ''));
      await expect(box.getByRole('button', { name: t.key.get })).toHaveCount(0);

      // The wallet signed the challenge's exact text for this account, the API got it, and nothing was sent on chain.
      const message = keyMessage(ACCOUNT, lang);
      const signs = await page.evaluate(() =>
        (window as unknown as { __walletCalls: { method: string; params?: unknown[] }[] }).__walletCalls.filter((c) => c.method === 'personal_sign').map((c) => c.params),
      );
      expect(signs).toEqual([['0x' + Buffer.from(message, 'utf8').toString('hex'), ACCOUNT]]);
      expect(seen.keys).toEqual([{ account: ACCOUNT, message, signature: '0x' + '5e'.repeat(65) }]);
      expect(await sentCalls(page)).toEqual([]);

      await box.getByRole('button', { name: t.key.copy }).click();
      await expect(box.getByRole('button', { name: t.key.copied })).toBeVisible();
      expect(await page.evaluate(() => (window as unknown as { __copied?: string }).__copied)).toBe(API_KEY);
      await fitsPhone(page, `key shown (${lang})`);
      await shot(page, `key-${lang}`, info.project.name);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });

  test('a wallet short of QUSDC, or a contract asking another price, cannot pay from the page', async ({ page }) => {
    await mockApi(page, { plans: { balance: '3000000', prices: { wallet: '300000000' } } });
    await page.goto('/plans?lang=ms');
    await page.getByTestId('plans-connect').click();
    const t = text.ms.plans;
    const builder = page.locator('[data-plan="builder"]');
    const wallet = page.locator('[data-plan="wallet"]');
    await expect(builder.getByTestId('plan-note')).toHaveText(t.short.replace('{amount}', '3').replaceAll('{symbol}', 'QUSDC').replace('{plan}', 'Builder').replace('{price}', '25'));
    await expect(wallet.getByTestId('plan-note')).toHaveText(t.priceDiffers.replace('{chain}', '300').replaceAll('{symbol}', 'QUSDC').replace('{plan}', 'Wallet').replace('{price}', '250'));
    await expect(builder.getByRole('button')).toBeDisabled();
    await expect(wallet.getByRole('button')).toBeDisabled();
    expect(await sentCalls(page)).toEqual([]);
    await fitsPhone(page, 'cannot pay (ms)');
  });
});
