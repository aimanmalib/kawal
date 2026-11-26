// /watch against mocked API answers: a bad address stays in the browser, a refused webhook shows the API's
// reason under the webhook field, a created watch shows its one-time token and secret and its feed (titles
// kept as text), the market feed, stopping with the token, both languages, and no side scroll at 320 px.
import { expect, test, type Page, type Route } from '@playwright/test';
import { join } from 'node:path';
import { mockApi } from './mock-api';

const shots = process.env.AUTOPILOT_BUKTI_DIR;
const shot = async (page: Page, name: string, project: string) => {
  if (shots) await page.screenshot({ path: join(shots, `kawal-p3b-${project}-${name}.png`), fullPage: true });
};
async function noSideScroll(page: Page, where: string) {
  const s = await page.evaluate(() => {
    const client = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > client + 0.5);
    return { scroll: document.documentElement.scrollWidth, client, wide: wide.slice(-3).map((e) => e.tagName + '.' + e.className) };
  });
  expect(s.scroll, `${where}: ${s.wide.join(' ')}`).toBeLessThanOrEqual(s.client);
}

const OWNER = '0x2d0aecc715e105bc223110387f73c35b04d3d2e6';
const ID = 'AbCdEfGhIjKlMnOp';
const TOKEN = 'tok_' + 'x'.repeat(28);
const item = (id: number, code: string, title: string, level: string) => ({
  id, code, block: 11_912_300 + id, tx: '0x' + String(id).padStart(64, '0'), link: 'https://mainnet.qie.digital/tx/0x' + String(id).padStart(64, '0'), title, level, created: '2026-11-15T02:00:00.000Z',
});

async function mockWatch(page: Page) {
  const seen: { posts: unknown[]; deletes: string[] } = { posts: [], deletes: [] };
  await page.route('**/v1/watch**', async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as { address: string; webhook?: string };
      seen.posts.push(body);
      if (body.webhook?.startsWith('http:')) return json(400, { error: 'invalid_webhook', message: 'Webhooks must use https://.' });
      return json(201, {
        id: ID, address: OWNER, name: null, token: TOKEN,
        webhook: body.webhook ? { url: body.webhook, secret: 'whsec_' + 'y'.repeat(37), signature: 'x-kawal-signature: t=<unix>,v1=hex(hmac_sha256(secret, t + "." + body))' } : null,
        feeds: { json: `/v1/watch/${ID}/feed`, atom: `/v1/watch/${ID}/feed.atom` },
      });
    }
    if (req.method() === 'DELETE') {
      seen.deletes.push(req.headers()['authorization'] ?? '');
      return req.headers()['authorization'] === `Bearer ${TOKEN}` ? route.fulfill({ status: 204 }) : json(404, { error: 'not_found', message: 'x' });
    }
    if (url.pathname === '/v1/watch/global/feed') return json(200, { id: 'global', title: 'm', items: [item(1, 'A5', 'QIEDEX prices QIE at 0.12 USD, 6.10% away from the oracle price 0.13 USD', 'caution')] });
    if (url.pathname === `/v1/watch/${ID}/feed`) {
      return json(200, { id: ID, title: 'f', items: [item(2, 'A1', 'New approval on token <img src=x onerror=alert(1)>: 0x00000000000000000000000000000000000000f1 may now spend from ' + OWNER, 'danger')] });
    }
    return json(404, { error: 'not_found', message: 'x' });
  });
  return seen;
}

test('subscribe, see the one-time secrets and feeds, then stop the watch', async ({ page }, info) => {
  await mockApi(page);
  const seen = await mockWatch(page);
  let dialogs = 0;
  page.on('dialog', (d) => {
    dialogs++;
    void d.dismiss();
  });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/watch');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Watch');
  await expect(page.getByTestId('feed-list')).toContainText('A5');
  await noSideScroll(page, 'empty form at 320 px');
  await shot(page, 'form', info.project.name);

  await page.locator('#watch-address').fill('0x123');
  await page.getByRole('button', { name: 'Start watching' }).click();
  await expect(page.locator('#watch-address-err')).toBeVisible();
  expect(seen.posts).toHaveLength(0);

  await page.locator('#watch-address').fill(OWNER);
  await page.locator('#watch-webhook').fill('http://hooks.example.com/k');
  await page.getByRole('button', { name: 'Start watching' }).click();
  await expect(page.locator('#watch-webhook-err')).toHaveText('Webhooks must use https://.');

  await page.locator('#watch-webhook').fill('https://hooks.example.com/k');
  await page.getByRole('button', { name: 'Start watching' }).click();
  const created = page.getByTestId('watch-created');
  await expect(created).toBeVisible();
  await expect(page.getByTestId('watch-token')).toHaveText(TOKEN);
  await expect(page.getByTestId('watch-secret')).toContainText('whsec_');
  await expect(created.getByTestId('feed-list')).toContainText('<img src=x onerror=alert(1)>');
  await expect(created.locator('img')).toHaveCount(0);
  expect(seen.posts.at(-1)).toEqual({ address: OWNER, webhook: 'https://hooks.example.com/k' });
  await noSideScroll(page, 'created at 320 px');
  await shot(page, 'created', info.project.name);

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.locator('#watch-stop-id').fill(ID);
  await page.locator('#watch-stop-token').fill(TOKEN);
  await page.getByRole('button', { name: 'Stop watching' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Stopped' })).toBeVisible();
  expect(seen.deletes).toEqual([`Bearer ${TOKEN}`]);
  expect(dialogs).toBe(0);
});

test('the page reads in Malay', async ({ page }, info) => {
  await mockApi(page);
  await mockWatch(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/watch');
  await page.getByRole('button', { name: 'MS', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pantau');
  await expect(page.getByRole('button', { name: 'Mula pantau' })).toBeVisible();
  await noSideScroll(page, 'malay at 320 px');
  await shot(page, 'ms', info.project.name);
  // At 320 px the places sit in the menu; the current page is marked there and fits the screen.
  await page.getByRole('button', { name: 'Menu' }).click();
  const box = await page.locator('.nav a[aria-current="page"]').boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 320).toBe(true);
});
