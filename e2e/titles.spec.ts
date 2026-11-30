// Each page has its own title (decision 0071): the server writes it into the HTML, and the app sets the same title
// when it starts, on every page change and when the language changes.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mockApi } from './mock-api';

type Web = Record<string, Record<string, string>>;
const read = (locale: string) => (JSON.parse(readFileSync(join(import.meta.dirname, '..', `config/i18n/${locale}.json`), 'utf8')) as { web: Web }).web;
const en = read('en');
const ms = read('ms');

test('every page has its own title, also after moving between pages and changing language', async ({ page }) => {
  await mockApi(page);
  await page.goto('/judge');
  await expect(page).toHaveTitle(`${en.judge!.title} · Kawal`);
  await page.goto('/');
  await expect(page).toHaveTitle(en.og!.title!);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.locator('.ftr').getByRole('link', { name: en.nav!.docs }).click();
  await expect(page).toHaveTitle(`${en.docs!.title} · Kawal`);
  await page.getByRole('button', { name: 'MS' }).click();
  await expect(page).toHaveTitle(`${ms.docs!.title} · Kawal`);
});
