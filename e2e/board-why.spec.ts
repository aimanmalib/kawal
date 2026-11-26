// The token board says why (J16): a one-line summary built from the API's reasonCounts, and each row's main
// reason in the reader's language, with the count of the rest. Checked at the device width and at 320 px.
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { mockApi } from './mock-api';

const shots = process.env.AUTOPILOT_BUKTI_DIR;

async function noSideScroll(page: Page, where: string) {
  const s = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(s.scroll, where).toBeLessThanOrEqual(s.client);
}

for (const lang of ['en', 'ms'] as const) {
  test(`the board shows each token's main reason and a summary of the reasons (${lang})`, async ({ page }, info) => {
    await mockApi(page);
    await page.goto('/tokens' + (lang === 'ms' ? '?lang=ms' : ''));
    const summary = page.getByTestId('board-summary');
    const reasons = page.getByTestId('board-reason');
    if (lang === 'en') {
      await expect(summary).toContainText('last checks of the 2 tokens other people listed');
      await expect(summary.locator('li')).toHaveText([
        '1 token whose owner can call functions that change it',
        '1 token whose QIEDEX pool holds almost none of the token',
        '1 token whose source code is not verified on the QIE explorer',
      ]);
      await expect(reasons.first()).toContainText('The token has an owner who can call mint(address,uint256)');
      await expect(reasons.first()).toContainText('+2 more reasons');
      await expect(reasons.last()).toContainText('Selling failed in the check: TRANSFER_FAILED');
      await expect(reasons.last()).toContainText('+1 more reason');
    } else {
      await expect(summary).toContainText('2 token yang disenaraikan orang lain');
      await expect(summary.locator('li').first()).toHaveText('1 token yang pemiliknya boleh memanggil fungsi yang mengubahnya');
      await expect(reasons.first()).toContainText('Token ini ada pemilik');
      await expect(reasons.first()).toContainText('+2 sebab lagi');
    }
    // The board's test token keeps its label.
    await expect(page.getByTestId('board').locator('li').last()).toContainText('test, do not buy');
    await noSideScroll(page, 'board');
    if (shots && lang === 'en') await page.screenshot({ path: join(shots, `kawal-j16-${info.project.name}-tokens.png`), fullPage: true });
    await page.setViewportSize({ width: 320, height: 720 });
    await page.evaluate(() => window.scrollTo(0, 400));
    await noSideScroll(page, 'board 320');
    if (shots && lang === 'en') await page.screenshot({ path: join(shots, `kawal-j16-${info.project.name}-tokens-320.png`), fullPage: true });
  });
}
