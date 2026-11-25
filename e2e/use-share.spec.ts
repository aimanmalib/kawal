// "Use so far" on the home page (outside against the project's own, read from /v1/stats; zeros shown with a way to
// try Kawal) and "Share this report" on a token page (system share sheet, else copy the link, else show it).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./mock-api";

const root = join(import.meta.dirname, "..");
const stats = JSON.parse(
  readFileSync(join(root, "e2e", "fixtures", "stats.json"), "utf8"),
);
const origin = (
  JSON.parse(readFileSync(join(root, "config", "share.json"), "utf8")) as {
    origin: string;
  }
).origin;
const QUSDC = "0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5";
const shots = process.env.AUTOPILOT_BUKTI_DIR;

/** Stats with nothing from outside: no counters, the router deployed with only the project's own swaps. */
const zeroStats = {
  ...stats,
  counters: Object.fromEntries(Object.keys(stats.counters).map((k) => [k, 0])),
  swaps: { deployed: true, swaps: 0, wallets: 0, internalSwaps: 7, toBlock: 1 },
};

async function noSideScroll(page: Page, where: string) {
  const sizes = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(sizes.scroll, where).toBeLessThanOrEqual(sizes.client);
}

const cell = (page: Page, row: string, col: "use-outside" | "use-own") =>
  page.locator(`[data-row="${row}"] .${col}`);

test("use so far puts outside use next to the project own, from the stats answer", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/?lang=en");
  const table = page.getByTestId("home-use-table");
  await table.scrollIntoViewIfNeeded();
  await expect(table.locator("tbody tr")).toHaveCount(3);
  const checks = stats.counters.previews + stats.counters.tokenChecks;
  await expect(cell(page, "checks", "use-outside")).toHaveText(String(checks));
  await expect(cell(page, "checks", "use-own")).toHaveText("not counted");
  await expect(cell(page, "wallets", "use-own")).toHaveText(
    String(stats.excludes.internalWallets.length),
  );
  // The fixture's router is not deployed: no swap numbers are made up.
  await expect(cell(page, "swaps", "use-outside")).toHaveText("—");
  await expect(page.getByTestId("home-use-zero")).toHaveCount(0);
});

test("zeros from outside are shown as zeros with a way to try, in both languages at 320 px", async ({
  page,
}, info) => {
  await mockApi(page, { stats: zeroStats });
  await page.setViewportSize({ width: 320, height: 720 });
  for (const lang of ["en", "ms"]) {
    await page.goto("/?lang=" + lang);
    const use = page.getByTestId("home-use");
    await use.scrollIntoViewIfNeeded();
    await expect(cell(page, "swaps", "use-outside")).toHaveText("0");
    await expect(cell(page, "swaps", "use-own")).toHaveText("7");
    await expect(cell(page, "wallets", "use-outside")).toHaveText("0");
    await expect(
      page.getByTestId("home-use-zero").locator("a"),
    ).toHaveAttribute("href", "/tokens");
    await noSideScroll(page, "home use " + lang);
    if (shots)
      await use.screenshot({
        path: join(shots, `kawal-j5-${info.project.name}-use-${lang}.png`),
      });
  }
});

test("share opens the system share sheet with the public link to the report", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __shared: unknown[] };
    w.__shared = [];
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (d: unknown) => void w.__shared.push(d),
    });
  });
  await mockApi(page);
  await page.goto("/token/" + QUSDC);
  await page.getByTestId("token-share").click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __shared: { url: string }[] }).__shared
            .length,
      ),
    )
    .toBe(1);
  const sent = await page.evaluate(
    () =>
      (window as unknown as { __shared: { url: string; text: string }[] })
        .__shared[0],
  );
  // The link is built from config/share.json origin, never from the page's host.
  expect(sent.url.startsWith(origin + "/token/")).toBe(true);
  expect(sent.text).toContain("QIE mainnet");
});

test("without a share sheet the link is copied, and shown when copying fails", async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[]; __copyFails: boolean };
    w.__copied = [];
    w.__copyFails = false;
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (s: string) => {
          if (w.__copyFails) throw new Error("denied");
          w.__copied.push(s);
        },
      },
    });
  });
  await mockApi(page);
  await page.goto("/token/" + QUSDC);
  await page.getByTestId("token-share").click();
  await expect(page.getByTestId("token-share-note")).toHaveText("Link copied.");
  const copied = await page.evaluate(
    () => (window as unknown as { __copied: string[] }).__copied,
  );
  expect(copied).toHaveLength(1);
  expect(copied[0].startsWith(origin + "/token/")).toBe(true);

  await page.evaluate(
    () => ((window as unknown as { __copyFails: boolean }).__copyFails = true),
  );
  await page.getByTestId("token-share").click();
  await expect(page.getByTestId("token-share-note")).toContainText(
    "Copy this link: " + origin + "/token/",
  );
  await noSideScroll(page, "token share");
  if (shots)
    await page.screenshot({
      path: join(shots, `kawal-j5-${info.project.name}-share.png`),
    });
});
