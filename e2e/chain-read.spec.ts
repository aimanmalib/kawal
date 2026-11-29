// "Read it on chain" (J20): the token page asks the public QIE RPC for KawalAttest.latest() from the browser and
// shows the verdict, check block and report hash, marked as matching Kawal's record or not. The RPC is answered
// here (route), once with Kawal's own mocked attestation and once with an answer recorded from mainnet; the
// page runs under the live CSP, so a connect-src that refused the RPC would fail the test.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { enforceCsp } from './csp';
import { ATTESTED, mockApi } from './mock-api';

const root = join(import.meta.dirname, '..');
const mainnet = JSON.parse(readFileSync(join(root, 'config', 'mainnet.json'), 'utf8')) as { rpc: string[]; kawal: { attest: string } };
const rec = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'chain-latest.json'), 'utf8')) as { result: string };
const QUSDC = '0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5';
const shots = process.env.AUTOPILOT_BUKTI_DIR;

const word = (n: number | bigint) => BigInt(n).toString(16).padStart(64, '0');
/** latest() as the contract would return the mocked attestation: (verdict, atBlock, atTime, reportHash). */
const sameAsKawal = '0x' + word(ATTESTED.verdict) + word(ATTESTED.reportBlock) + word(1_795_000_000) + ATTESTED.reportHash.slice(2);

/** Answers the public RPC: the token page's "what is this address" reads as a token, and KawalAttest.latest() with
 *  `result`. Only the calls to KawalAttest are recorded. */
async function answerRpc(page: Page, result: string) {
  const calls: { to: string; data: string }[] = [];
  await page.route(mainnet.rpc[0] + '**', async (route) => {
    const body = route.request().postDataJSON() as { method: string; params: [{ to: string; data: string }] };
    const reply = (r: string) => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, result: r }) });
    if (body.method === 'eth_getCode') return reply('0x6080604052');
    if (body.params[0]?.to?.toLowerCase() !== mainnet.kawal.attest.toLowerCase()) return reply('0x' + word(6));
    calls.push(body.params[0]);
    return reply(result);
  });
  return calls;
}

async function noSideScroll(page: Page, where: string) {
  const s = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(s.scroll, where).toBeLessThanOrEqual(s.client);
}

for (const lang of ['en', 'ms'] as const) {
  test(`the token page reads the verdict on chain and says it matches Kawal's record (${lang})`, async ({ page }, info) => {
    const csp = await enforceCsp(page);
    await mockApi(page, { swap: true });
    const calls = await answerRpc(page, sameAsKawal);
    await page.goto(`/token/${QUSDC}${lang === 'ms' ? '?lang=ms' : ''}`);
    const panel = page.getByTestId('chain-read');
    await panel.getByRole('button', { name: lang === 'en' ? 'Read it on chain' : 'Baca di rantaian' }).click();
    const agree = panel.getByTestId('chain-agree');
    await expect(agree).toHaveAttribute('data-agree', 'matches');
    await expect(agree).toContainText(lang === 'en' ? 'Matches Kawal’s record' : 'Sepadan dengan rekod Kawal');
    await expect(panel).toContainText(lang === 'en' ? 'Selling looks blocked or heavily taxed' : /./);
    await expect(panel).toContainText('11,900,002');
    await expect(panel).toContainText(ATTESTED.reportHash);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.to).toBe(mainnet.kawal.attest);
    expect(calls[0]!.data.toLowerCase()).toContain(QUSDC.slice(2).toLowerCase());
    await page.setViewportSize({ width: 320, height: 720 });
    await noSideScroll(page, 'token 320 after reading');
    if (shots) await csp.quietly(() => panel.screenshot({ path: join(shots, `kawal-j20-matches-${lang}-${info.project.name}.png`) }));
    expect(csp.problems).toEqual([]);
  });
}

test('an attestation that is not the one Kawal shows is marked as differing', async ({ page }, info) => {
  const csp = await enforceCsp(page);
  await mockApi(page, { swap: true });
  await answerRpc(page, rec.result);
  await page.goto(`/token/${QUSDC}`);
  const panel = page.getByTestId('chain-read');
  await panel.getByRole('button', { name: 'Read it on chain' }).click();
  await expect(panel.getByTestId('chain-agree')).toHaveAttribute('data-agree', 'differs');
  await expect(panel).toContainText('12,174,999');
  await expect(panel.getByRole('button', { name: 'Read again' })).toBeVisible();
  if (shots) await csp.quietly(() => panel.screenshot({ path: join(shots, `kawal-j20-differs-${info.project.name}.png`) }));
  expect(csp.problems).toEqual([]);
});

test('an RPC that does not answer is reported, and reading again is offered', async ({ page }) => {
  const csp = await enforceCsp(page);
  await mockApi(page, { swap: true });
  await page.route(mainnet.rpc[0] + '**', (route) => route.fulfill({ status: 502, headers: { 'access-control-allow-origin': '*' }, body: 'bad gateway' }));
  await page.goto(`/token/${QUSDC}`);
  const panel = page.getByTestId('chain-read');
  await panel.getByRole('button', { name: 'Read it on chain' }).click();
  await expect(panel.getByRole('status')).toContainText('The QIE RPC did not answer (HTTP 502)');
  await expect(panel.getByRole('button', { name: 'Read again' })).toBeEnabled();
  expect(csp.problems.filter((p) => !p.includes('502'))).toEqual([]);
});
