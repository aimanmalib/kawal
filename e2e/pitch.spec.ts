// /pitch renders deck/kandungan.json (English) and deck/kandungan.ms.json (Malay), the files the deck engine prints
// to docs/deck.pdf: every slide title in order, the team slide with the one AI disclosure, screenshots that load, the
// PDF link that serves the PDF, no side scroll at 320 px, and at 1440 px no slide's text past its frame.
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mockApi } from "./mock-api";

const root = join(import.meta.dirname, "..");
const read = (p: string) => JSON.parse(readFileSync(join(root, p), "utf8"));
type Slide = { id: string; tajuk: string; gambar?: string };
const decks = {
  en: read("deck/kandungan.json") as { slaid: Slide[] },
  ms: read("deck/kandungan.ms.json") as { slaid: Slide[] },
};
const text = {
  en: read("config/i18n/en.json").web,
  ms: read("config/i18n/ms.json").web,
};
const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const shots = process.env.AUTOPILOT_BUKTI_DIR;

async function noSideScroll(page: Page, where: string) {
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const s = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(s.scroll, where).toBeLessThanOrEqual(s.client);
}

for (const lang of ["en", "ms"] as const) {
  test(`pitch in ${lang} shows the deck source slide for slide at 320 px`, async ({
    page,
    request,
  }, info) => {
    await mockApi(page);
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(`/pitch?lang=${lang}`);
    const deck = decks[lang];
    await expect(page.getByTestId("slide")).toHaveCount(deck.slaid.length);
    await expect(
      page.getByTestId("slide").getByRole("heading", { level: 2 }),
    ).toHaveText(deck.slaid.map((s) => s.tajuk));

    const team = page.locator('[data-slide="team"]');
    expect(
      norm((await team.getByRole("listitem").allTextContents()).join(" ")),
    ).toBe(text[lang].common.aiDisclosure);

    const imgs = page.getByTestId("slide").locator("img");
    await expect(imgs).toHaveCount(deck.slaid.filter((s) => s.gambar).length);
    for (const img of await imgs.all()) {
      await img.scrollIntoViewIfNeeded();
      await expect
        .poll(() =>
          img.evaluate(
            (e: HTMLImageElement) => e.complete && e.naturalWidth > 0,
          ),
        )
        .toBe(true);
    }

    const pdf = await page.getByTestId("pitch-pdf").getAttribute("href");
    const res = await request.get(pdf!);
    expect(res.status()).toBe(200);
    expect((await res.body()).subarray(0, 5).toString()).toBe("%PDF-");

    await noSideScroll(page, `/pitch ${lang} at 320 px`);
    if (shots)
      await page.screenshot({
        path: join(shots, `pitch-320-${lang}-${info.project.name}.png`),
        fullPage: true,
      });
  });
}

for (const lang of ["en", "ms"] as const) {
  test(`pitch in ${lang} at 1440 px keeps every slide inside its frame`, async ({
    page,
  }, info) => {
    await mockApi(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/pitch?lang=${lang}`);
    await expect(page.getByTestId("slide")).toHaveCount(
      decks[lang].slaid.length,
    );
    for (const img of await page.getByTestId("slide").locator("img").all()) {
      await img.scrollIntoViewIfNeeded();
      await expect
        .poll(() =>
          img.evaluate(
            (e: HTMLImageElement) => e.complete && e.naturalWidth > 0,
          ),
        )
        .toBe(true);
    }
    const bad = await page
      .getByTestId("slide")
      .evaluateAll((els) =>
        els
          .filter(
            (e) =>
              e.scrollHeight > e.clientHeight + 1 ||
              e.scrollWidth > e.clientWidth + 1,
          )
          .map((e) => e.getAttribute("data-slide")),
      );
    expect(bad, `${lang} slides with content past the frame`).toEqual([]);
    if (shots)
      await page.screenshot({
        path: join(shots, `pitch-1440-${lang}-${info.project.name}.png`),
        fullPage: true,
      });
  });
}
