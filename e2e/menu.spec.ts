// The header on a phone: one Menu button opens the places, the judge links and the wallet as a solid sheet; the page
// behind it does not scroll, Escape closes it and returns focus, and a new page closes it. On a wide screen the same
// links sit in one row that never scrolls, in English and Malay, with "For judges" and "Docs" beside the language switch.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mockApi } from './mock-api';

const text = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'config/i18n/en.json'), 'utf8')) as {
  web: { nav: Record<string, string> };
};
const textMs = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'config/i18n/ms.json'), 'utf8')) as typeof text;

const shots = process.env.AUTOPILOT_BUKTI_DIR;
const places = ['preview', 'tokens', 'approvals', 'lend', 'watch', 'swap'] as const;

async function sideScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

for (const width of [320, 390, 960]) {
  test(`at ${width} px the menu shows every place after scrolling, locks the page and closes`, async ({ page }, info) => {
    await mockApi(page, { swap: true });
    await page.setViewportSize({ width, height: 720 });
    await page.goto('/');
    const button = page.getByRole('button', { name: 'Menu' });
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(await sideScroll(page)).toBeLessThanOrEqual(0);
    await page.evaluate(() => window.scrollTo(0, 1500));
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    const nav = page.getByRole('navigation', { name: text.web.nav.label! });
    for (const p of places) {
      const box = await nav.getByRole('link', { name: text.web.nav[p]!, exact: true }).boundingBox();
      expect(box, p).not.toBeNull();
      expect(box!.x >= 0 && box!.x + box!.width <= width && box!.y >= 0 && box!.y + box!.height <= 720, p).toBe(true);
    }
    await expect(page.getByRole('link', { name: text.web.nav.judge! }).first()).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.hdr')!).backdropFilter || 'none')).toBe('none');
    expect(await sideScroll(page)).toBeLessThanOrEqual(0);
    if (shots) await page.screenshot({ path: join(shots, `kawal-j21-menu-${info.project.name}-${width}.png`) });
    await page.keyboard.press('Escape');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toBeFocused();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden');
    await button.click();
    await nav.getByRole('link', { name: text.web.nav.tokens!, exact: true }).click();
    await expect(page).toHaveURL(/\/tokens$/);
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(nav).toBeHidden();
  });
}

for (const width of [1056, 1440]) {
  test(`at ${width} px every place is in the header row, without a menu, in both languages`, async ({ page }) => {
    await mockApi(page, { swap: true });
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Menu' })).toBeHidden();
    const nav = page.locator('#site-nav'); // its accessible name changes with the language
    await expect(nav.getByRole('link', { name: 'Swap' })).toBeVisible();
    for (const lang of ['EN', 'MS']) {
      await page.locator('.lang').getByRole('button', { name: lang, exact: true }).click();
      const words = (lang === 'EN' ? text : textMs).web.nav;
      for (const k of ['judge', 'docs']) await expect(page.locator('.hdr').getByRole('link', { name: words[k]!, exact: true }), `${k} in ${lang}`).toBeVisible();
      const fit = await nav.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
      expect(fit.scroll, `nav row in ${lang}`).toBeLessThanOrEqual(fit.client);
      expect(await sideScroll(page), `page in ${lang}`).toBeLessThanOrEqual(0);
      const row = await page.locator('.hdr-row').evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
      expect(row.scroll, `header row in ${lang}`).toBeLessThanOrEqual(row.client);
    }
  });
}

test('the same mark sits in the header, the saved answer and the footer', async ({ page }) => {
  await mockApi(page);
  await page.goto('/');
  await expect(page.locator('.hdr .mark-tile')).toHaveCount(1);
  await expect(page.locator('.answer-frame .mark-tile')).toHaveCount(1);
  await expect(page.locator('.ftr .mark-tile')).toHaveCount(1);
  const fills = await page.locator('.mark-tile rect').evaluateAll((els) => els.map((e) => getComputedStyle(e).fill));
  expect(new Set(fills).size).toBe(1);
});
