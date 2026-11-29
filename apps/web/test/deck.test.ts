// The deck source: the Malay file is the English one slide for slide (same ids, kinds, screenshots of the same
// page and the same numbers), the team slide carries the one AI disclosure word for word in each language, and the
// link rule /pitch uses is the deck engine's. The committed PDF is the one the engine printed from the committed source.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../../deck/kandungan.json";
import ms from "../../../deck/kandungan.ms.json";
import textEn from "../../../config/i18n/en.json";
import textMs from "../../../config/i18n/ms.json";
import jana from "../../../deck/JANA.json";
import {
  deckFor,
  deckImage,
  linkParts,
  type Deck,
  type DeckSlide,
} from "../src/lib/deck";

const deckDir = join(import.meta.dirname, "..", "..", "..", "deck");
const numbers = (s: DeckSlide) =>
  [
    s.tajuk,
    s.lead,
    s.kapsyen,
    ...(s.poin ?? []),
    ...(s.kaki ?? []),
    ...(s.angka ?? []).flatMap((a) => [a.nilai, a.label]),
  ]
    .join("\n")
    .match(/\d[\d,.]*\d|\d/g)
    ?.sort() ?? [];

describe("deck source", () => {
  const pairs = (en as Deck).slaid.map(
    (s, i) => [s, (ms as Deck).slaid[i]!] as const,
  );

  it("has the same slides in English and Malay", () => {
    expect((ms as Deck).slaid.map((s) => [s.id, s.jenis])).toEqual(
      (en as Deck).slaid.map((s) => [s.id, s.jenis]),
    );
  });

  it("shows the same page in each screenshot and the same numbers on each slide", () => {
    for (const [e, m] of pairs) {
      expect(m.gambar?.replace("/ms-", "/en-"), e.id).toBe(e.gambar);
      expect(numbers(m), e.id).toEqual(numbers(e));
    }
  });

  it("points every screenshot at a file the build bundles", () => {
    for (const s of [...(en as Deck).slaid, ...(ms as Deck).slaid].filter(
      (x) => x.gambar,
    )) {
      expect(existsSync(join(deckDir, s.gambar!)), s.gambar).toBe(true);
      expect(deckImage(s.gambar!), s.gambar).toMatch(/\.(png|webp)/);
    }
  });

  it("takes every number on the business slide from measure-business (docs/MEASURED.md) or the planned prices (config/pricing.json)", () => {
    const measured = readFileSync(join(deckDir, "..", "docs", "MEASURED.md"), "utf8");
    const section = /<!-- measure-business:start -->([\s\S]*?)<!-- measure-business:end -->/.exec(measured)?.[1];
    expect(section).toBeDefined();
    const pricing = JSON.parse(readFileSync(join(deckDir, "..", "config", "pricing.json"), "utf8")) as { currency: string; plans: { price: number; limitsTimes: number }[] };
    const planned = pricing.plans.flatMap((p) => [String(p.price), String(p.limitsTimes)]);
    const source = new Set([...(section!.match(/\d[\d,.]*\d|\d/g) ?? []), ...planned]);
    for (const deck of [en as Deck, ms as Deck]) {
      const business = deck.slaid.find((s) => s.id === "business")!;
      const shown = numbers(business);
      expect(shown.length).toBeGreaterThan(0);
      for (const n of shown) expect(source.has(n), `${n} on the business slide`).toBe(true);
      // A price is only ever the planned one, in its own currency, never dollars or ringgit.
      expect(JSON.stringify(business)).not.toMatch(/\$ ?\d|\bUSD ?\d|\bRM ?\d/i);
      for (const p of pricing.plans.filter((x) => x.price > 0)) expect(JSON.stringify(business)).toContain(`${p.price} ${pricing.currency}`);
    }
  });

  it("carries the one AI disclosure word for word on the team slide", () => {
    for (const [deck, disclosure] of [
      [en as Deck, textEn.web.common.aiDisclosure],
      [ms as Deck, textMs.web.common.aiDisclosure],
    ] as const) {
      const team = deck.slaid.find((s) => s.id === "team")!;
      expect(team.poin!.join(" ")).toBe(disclosure);
    }
  });

  it("was printed from the committed source: docs/deck.pdf and deck/JANA.json match deck/kandungan.json", () => {
    const sha = (p: string) =>
      createHash("sha256")
        .update(readFileSync(join(deckDir, "..", p)))
        .digest("hex");
    expect(jana.kandungan.fail).toBe("deck/kandungan.json");
    expect(
      sha(jana.kandungan.fail),
      "deck/kandungan.json changed since the deck was printed: run the deck engine again",
    ).toBe(jana.kandungan.sha256);
    expect(
      sha(jana.pdf),
      "docs/deck.pdf is not the PDF the engine recorded",
    ).toBe(jana.sha256_pdf);
    expect(jana.slaid).toBe((en as Deck).slaid.length);
  });

  it("falls back to English for a language without a deck", () => {
    expect(deckFor("ms").bahasa).toBe("ms");
    expect(deckFor("xx").bahasa).toBe("en");
  });
});

describe("linkParts", () => {
  it("links https URLs and leaves the trailing full stop as text", () => {
    expect(linkParts("See https://kawal.sasateguh.com/judge. Done")).toEqual([
      { text: "See " },
      { href: "https://kawal.sasateguh.com/judge" },
      { text: ". Done" },
    ]);
    expect(linkParts("no link")).toEqual([{ text: "no link" }]);
  });
});
