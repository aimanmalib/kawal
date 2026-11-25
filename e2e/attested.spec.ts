// On-chain attestations (J7): a token page names the block its verdict was attested in and links the attesting
// transaction on the explorer, saying so when that attestation is of an older check; the board lists the totals.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ATTESTED, mockApi } from './mock-api';

const root = join(import.meta.dirname, '..');
const explorer = (JSON.parse(readFileSync(join(root, 'config', 'mainnet.json'), 'utf8')) as { explorer: { url: string } }).explorer.url;
const QUSDC = '0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5';
const shots = process.env.AUTOPILOT_BUKTI_DIR;

async function noSideScroll(page: Page, where: string) {
  const s = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(s.scroll, where).toBeLessThanOrEqual(s.client);
}

for (const lang of ['en', 'ms'] as const) {
  test(`the token page links the attesting transaction (${lang})`, async ({ page }, info) => {
    await mockApi(page);
    await page.goto(`/token/${QUSDC}${lang === 'ms' ? '?lang=ms' : ''}`);
    const line = page.getByTestId('attested');
    await expect(line).toBeVisible();
    const stamp = line.getByRole('link');
    await expect(stamp).toHaveText(lang === 'en' ? 'Attested on chain at block 11,908,411' : /blok 11,908,411/);
    await expect(stamp).toHaveAttribute('href', `${explorer}/tx/${ATTESTED.tx}`);
    // The mocked attestation is of an older check (other hash): the page says which verdict it recorded and when.
    await expect(line).toContainText('11,900,002');
    await page.setViewportSize({ width: 320, height: 720 });
    await noSideScroll(page, 'token 320');
    if (shots) await page.screenshot({ path: join(shots, `kawal-j7-report-${lang}-${info.project.name}.png`) });
  });
}

test('the board shows the on-chain totals and the block of each attested token', async ({ page }, info) => {
  await mockApi(page);
  await page.goto('/tokens');
  const total = page.getByTestId('board-attested');
  await expect(total).toContainText('41 verdicts on chain in 38 transactions');
  await expect(total.getByRole('link')).toHaveAttribute('href', `${explorer}/tx/${ATTESTED.tx}`);
  await expect(page.getByTestId('board').locator('li').first()).toContainText('attested at block 11,908,411');
  await page.setViewportSize({ width: 320, height: 720 });
  await noSideScroll(page, 'board 320');
  if (shots) await page.screenshot({ path: join(shots, `kawal-j7-board-${info.project.name}.png`), fullPage: true });
});
