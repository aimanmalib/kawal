# Kawal design

Kawal is a calm, exact safety tool. People reach it on a phone, mid-decision, often from a link, about to sign
something. The page must answer "what happens if I sign this?" in the first screen, in plain words, and show the
proof (the block it was read at, the explorer link) right next to the answer.

## Direction (fixed)

- Dark neutral background (graphite with a faint green cast), one accent, three level colours.
- Levels are never colour alone: each has its own icon shape (circle `i`, triangle `!`, octagon `×`) and a
  written label from the API in the reader's language.
- Numbers, addresses, hashes and calldata are monospace with tabular figures. Prose is never monospace.
- Every answer carries a **block stamp** ("Block 11,908,390"), linked to the explorer: the signature element.
- The **mark** is a lime tile with a tick over a rule ("checked, at this block"), drawn once in `Mark.tsx` and used in
  the header, the home page's saved answer, the footer and the favicon (decision 0054).
- Mobile first. Wider screens only add room (one breakpoint at 40rem; from 66rem the home page takes the header's
  width, with section headings in a left column, decision 0038).
- No animated blur, no `backdrop-filter`, no glass. The sticky header is solid. Below 66rem the places and the wallet
  sit in a solid Menu sheet under the header; the page behind it is locked on `html`.

## Tokens (`apps/web/src/styles/tokens.css`)

| Role | Value | Use |
|---|---|---|
| `--bg` / `--surface` / `--surface-2` | `#0f1211` / `#161a19` / `#1d2221` | page, panels, raised popovers |
| `--line` / `--line-strong` | `#2b3230` / `#3b4442` | hairlines, panel and popover borders |
| `--line-control` | `#66716e` | form field borders (3:1 or more against every surface) |
| `--text` / `--text-2` / `--text-3` | `#e8ecea` / `#a9b2ae` / `#87918d` | body, secondary, placeholders |
| `--accent` | `#c4ef6a` (signal lime) | primary action, current nav item, focus ring, mark |
| `--info` / `--caution` / `--danger` | `#8ec9ff` / `#f5c453` / `#ff7d6e` | warning levels (with `*-soft` fills) |
| `--ok` | `#7fdca4` | success outcome, "no problems found", positive deltas |
| `--danger-on-surface` | `#2d2422` | `--danger-soft` mixed over `--surface` as one opaque colour (the home answer's verdict) |

Type: Hanken Grotesk (variable, self-hosted) for text; JetBrains Mono (variable, self-hosted) for data.
Display size `clamp(2rem, …, 3.5rem)` with -0.03em tracking; the home headline alone uses `--step-hero` (up to 76 px,
-0.035em); body 16 px / 1.55. Home section headings carry a small mono tag in the accent naming the interface the
section is about (an RPC method, an API route, a contract function), never a decorative number.
Radius 6 px on controls, 12 px on panels. Elevation only on popovers (one soft shadow).
Motion: colour transitions and a 3 px arrow nudge, 180 ms ease-out; all off under `prefers-reduced-motion`.

## Patterns

- **Outcome / verdict panel:** icon, one-line headline, reasons, block stamp. Tinted with the level's soft fill.
- **Warning:** level badge, title, one-sentence "why", rule id and an evidence link. Sorted danger → info.
- **Ledger:** what changes for the sender; numbers right-aligned, green up / red down, USD and gas as sub-lines.
- **Call tree:** closed `<details>`; depth shown by indent and a hairline.
- **Answer frame (home):** a saved real answer under a plain browser bar, solid surface, its block stamp and a
  link to run it again. Real media (demo video with a poster, screenshots) are WebP files with their pixel size.
- **Board:** rows, not cards; verdict with icon; max tax in mono. Kawal's own test tokens carry a tag.

## Rules

- Third-party strings (token names, symbols, revert reasons) are text, never HTML.
- No moral labels for third-party tokens: state the measured fact and the block.
- All UI text lives in `config/i18n/{en,ms}.json` under `web.*`; English is the default.
- No third-party scripts, fonts or analytics.
- Checked on WebKit (iPhone 13) and at 320 px: no sideways scroll on any page, popovers stay on screen.

## Checked by tests (`e2e/a11y.spec.ts`)

- Contrast is measured in the rendered page on every route, in both languages, on WebKit (iPhone 13) and desktop
  Chromium: text 4.5:1 (3:1 for large text) against the background actually behind it, and form field borders 3:1
  against the field fill and the surface around it. The per-page minimum is written to the test evidence folder.
- Keyboard (desktop): the first Tab shows the skip link; every control on every page is reached once, with a
  2 px focus ring that stays on screen.
- 320 px: no page scrolls sideways after scrolling half way, with every disclosure open, in English and Malay.
- Load: home, preview and token pages are in the main bundle; the other pages load when first opened.
