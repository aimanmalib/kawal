// Home page first screen and story (decision 0038): a saved real preview is on screen without a click, the page carries
// real media (demo video with its poster, a screenshot), the RPC answer and the refused buys come from
// docs/MEASURED.md, the sections follow the story order, and nothing scrolls sideways at 320 px in either language.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { mockApi } from './mock-api';

const root = join(import.meta.dirname, '..');
const gallery = JSON.parse(readFileSync(join(root, 'config', 'gallery.json'), 'utf8')) as {
  homeProof: { hash: string }[];
  homeMedia: { poster: { src: string }; shot: { src: string } };
};
const measured = readFileSync(join(root, 'docs', 'MEASURED.md'), 'utf8');
const shots = process.env.AUTOPILOT_BUKTI_DIR;
const ORDER = ['home-problem', 'home-product', 'home-proof', 'home-gallery', 'home-how', 'home-who', 'home-use', 'home-faq', 'home-built'];

async function noSideScroll(page: Page, where: string) {
  const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(sizes.scroll, where).toBeLessThanOrEqual(sizes.client);
}

test('the first screen shows a saved real preview with two danger warnings, without a click', async ({ page }, info) => {
  const seen = await mockApi(page);
  if (info.project.name === 'chromium-desktop') await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?lang=en');
  const frame = page.getByTestId('home-preview');
  await expect(frame.getByTestId('home-preview-verdict')).toBeVisible();
  await expect(frame.getByTestId('home-preview-verdict')).toContainText('2 danger warnings');
  await expect(frame.locator('.frame-warnings li')).toHaveCount(2);
  await expect(frame.locator('.frame-warnings')).not.toContainText(/0x[0-9a-fA-F]{40}/);
  await expect(frame.locator('a.stamp')).toHaveAttribute('href', /\/block\/\d+$/);
  await expect(page.locator('#omni')).toBeVisible();
  // In the first screen on both: beside the box on a desktop, right under it on an iPhone 13.
  await expect(frame.getByTestId('home-preview-verdict')).toBeInViewport({ ratio: 1 });
  expect(seen.simulate).toHaveLength(0);
  if (shots) await page.screenshot({ path: join(shots, `kawal-j11b-${info.project.name}-first.png`) });

  await frame.getByTestId('home-preview-rerun').click();
  await expect(page).toHaveURL(/\/tx\?from=0x[0-9a-fA-F]{40}&to=0x[0-9a-fA-F]{40}&data=0x095ea7b3/);

  await page.goto('/?lang=ms');
  await expect(page.getByTestId('home-preview-verdict')).toContainText('2 amaran bahaya');
});

test('the story carries real media and quotes its facts from MEASURED.md, in order', async ({ page, request }, info) => {
  await mockApi(page);
  if (info.project.name === 'chromium-desktop') await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?lang=en');
  const ids = await page.locator('.home > section').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  expect(ids).toEqual(ORDER);

  const answer = page.getByTestId('home-rpc-answer');
  await expect(answer).toContainText('-32601');
  expect(measured).toContain((await answer.textContent()) ?? 'missing');

  const refused = page.getByTestId('home-refused');
  await expect(refused).toHaveCount(gallery.homeProof.length);
  for (const r of gallery.homeProof) expect(measured).toContain(r.hash);

  const video = page.getByTestId('home-video');
  await expect(video).toHaveAttribute('preload', 'none');
  expect(await video.evaluate((v: HTMLVideoElement) => v.autoplay)).toBe(false);
  for (const src of [gallery.homeMedia.poster.src, gallery.homeMedia.shot.src]) {
    const res = await request.get(src);
    expect(res.status(), src).toBe(200);
    expect(res.headers()['content-type']).toContain('image/webp');
  }
  const img = page.getByTestId('home-shot');
  await img.scrollIntoViewIfNeeded();
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
  await expect(img).toHaveAttribute('alt', /SellProbeFailed/);
  if (shots) await page.screenshot({ path: join(shots, `kawal-j11b-${info.project.name}-full.png`), fullPage: true });
});

test('the home page fits 320 px in both languages, with every question open', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 720 });
  for (const lang of ['en', 'ms']) {
    await page.goto('/?lang=' + lang);
    await expect(page.getByTestId('home-preview-verdict')).toBeVisible();
    await page.locator('.faq details').evaluateAll((els) => els.forEach((d) => d.setAttribute('open', '')));
    await page.getByTestId('home-built').scrollIntoViewIfNeeded();
    await noSideScroll(page, 'home 320 ' + lang);
  }
});

// Who the page is for, in one line under the heading (round 4, J25): the words come from config/i18n in each language.
const forLine = (lang: 'en' | 'ms') =>
  (JSON.parse(readFileSync(join(root, 'config', 'i18n', `${lang}.json`), 'utf8')) as { web: { home: { for: string } } }).web.home.for;

test('the line under the heading says who Kawal is for, in both languages', async ({ page }, info) => {
  await mockApi(page);
  if (info.project.name === 'chromium-desktop') await page.setViewportSize({ width: 1440, height: 900 });
  for (const lang of ['en', 'ms'] as const) {
    await page.goto(`/?lang=${lang}`);
    const line = page.locator('.hero h1 + p');
    await expect(line).toHaveText(forLine(lang));
    await expect(line).toBeVisible();
    await noSideScroll(page, 'home for-line ' + lang);
    if (shots) await page.screenshot({ path: join(shots, `kawal-j25-${info.project.name}-${lang}.png`) });
  }
  await page.setViewportSize({ width: 320, height: 640 });
  for (const lang of ['en', 'ms'] as const) {
    await page.goto(`/?lang=${lang}`);
    await expect(page.locator('.hero h1 + p')).toHaveText(forLine(lang));
    await noSideScroll(page, 'home for-line 320 ' + lang);
    if (shots) await page.screenshot({ path: join(shots, `kawal-j25-${info.project.name}-320-${lang}.png`) });
  }
});
