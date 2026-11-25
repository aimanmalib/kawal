// "Who built this" on /judge: the name and profiles from config/team.json and the one AI disclosure text
// (web.common.aiDisclosure, equal to the marked block in docs/hantar/POLISI-AI.md), in English and Malay, with no
// side scroll at 320 px. The /pitch team slide carries the same disclosure from the deck source (pitch.spec.ts).
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mockApi } from './mock-api';

const root = join(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const text = { en: JSON.parse(read('config/i18n/en.json')).web, ms: JSON.parse(read('config/i18n/ms.json')).web };
const team = JSON.parse(read('config/team.json')) as { name: string; links: { id: string; href: string; label: string }[] };
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const shots = process.env.AUTOPILOT_BUKTI_DIR;

test('the disclosure in the policy note is the text the pages show', () => {
  const block = /<!-- disclosure -->([\s\S]*?)<!-- \/disclosure -->/.exec(read('docs/hantar/POLISI-AI.md'));
  expect(block).not.toBeNull();
  const disclosure = norm(block![1]!);
  expect(disclosure).toBe(text.en.common.aiDisclosure);
  for (const f of ['README.md', 'AI_USAGE.md']) expect(norm(read(f)), f).toContain(disclosure);
});

for (const path of ['/judge']) {
  test(`${path} shows who built Kawal with the AI disclosure in English and Malay`, async ({ page }, info) => {
    await mockApi(page);
    await page.setViewportSize({ width: 320, height: 720 });
    for (const lang of ['en', 'ms'] as const) {
      await page.goto(`${path}?lang=${lang}`);
      const box = page.getByTestId('who-built');
      await expect(box).toHaveCount(1);
      await expect(box.getByRole('heading', { name: text[lang].common.whoBuilt.title })).toBeVisible();
      await expect(box).toContainText(team.name);
      for (const l of team.links) await expect(box.getByRole('link', { name: new RegExp(l.label) })).toHaveAttribute('href', l.href);
      await expect(box.getByTestId('ai-disclosure')).toHaveText(text[lang].common.aiDisclosure);
      await box.scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const s = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(s.scroll, `${path} ${lang} at 320 px`).toBeLessThanOrEqual(s.client);
    }
    if (shots) await page.getByTestId('who-built').screenshot({ path: join(shots, `who-built${path.replace('/', '-')}-${info.project.name}.png`) });
  });
}
