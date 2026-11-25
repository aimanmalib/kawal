// Home page story: "Who it is for" with the sourced case, and the gallery of saved previews of real mainnet
// transactions (apps/web/public/gallery/home.json). A card opens /tx with the saved answer already shown and
// runs no preview of its own. Checked in English and Malay, and at 320 px with no sideways scroll.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { mockApi } from './mock-api';

const root = join(import.meta.dirname, '..');
const config = JSON.parse(readFileSync(join(root, 'config', 'gallery.json'), 'utf8')) as { homeGallery: { label: string }[]; homeStory: { source: string } };
const shots = process.env.AUTOPILOT_BUKTI_DIR;

async function noSideScroll(page: Page, where: string) {
  const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(sizes.scroll, where).toBeLessThanOrEqual(sizes.client);
}

async function shot(page: Page, name: string, project: string) {
  if (shots) await page.screenshot({ path: join(shots, `kawal-j11-${project}-${name}.png`), fullPage: true });
}

test('home tells who Kawal is for and links the source of its real-world case', async ({ page }, info) => {
  await mockApi(page);
  await page.goto('/?lang=en');
  const who = page.getByTestId('home-who');
  await expect(who.getByRole('heading', { level: 2 })).toHaveText('Who it is for');
  await expect(who.getByRole('heading', { level: 3 })).toHaveCount(4);
  await expect(page.getByTestId('home-story').locator(`a[href="${config.homeStory.source}"]`)).toBeVisible();
  await expect(page.getByTestId('home-gallery').locator('a.shot')).toHaveCount(config.homeGallery.length);
  await noSideScroll(page, 'home');
  await shot(page, 'home-en', info.project.name);

  await page.goto('/?lang=ms');
  await expect(page.getByTestId('home-who').getByRole('heading', { level: 2 })).toHaveText('Untuk siapa');
  await expect(page.getByTestId('home-gallery').locator('a.shot')).toHaveCount(config.homeGallery.length);
  await shot(page, 'home-ms', info.project.name);
});

test('a gallery card opens the saved preview without running one', async ({ page }, info) => {
  // Opens the (long) home page once per card: give it three times the default time on a busy machine.
  test.slow();
  const seen = await mockApi(page);
  await page.goto('/?lang=en');
  for (const { label } of config.homeGallery) {
    await page.goto('/?lang=en');
    await page.getByTestId('gallery-' + label).click();
    await expect(page).toHaveURL(new RegExp('/tx\\?.*gallery=' + label));
    await expect(page.getByTestId('gallery-saved')).toBeInViewport();
    await expect(page.getByTestId('preview')).toBeVisible();
    await noSideScroll(page, 'saved preview ' + label);
  }
  expect(seen.simulate).toHaveLength(0);
  await shot(page, 'saved-preview', info.project.name);
});

test('the new sections fit 320 px in both languages', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 720 });
  for (const lang of ['en', 'ms']) {
    await page.goto('/?lang=' + lang);
    await expect(page.getByTestId('home-gallery').locator('a.shot').first()).toBeVisible();
    await page.getByTestId('home-who').scrollIntoViewIfNeeded();
    await noSideScroll(page, 'home 320 ' + lang);
  }
});
