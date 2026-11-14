# 0007. Web app: static React build, text and chain facts from config

- Status: accepted
- Date: 2026-11-15

## Context

PRD 4.11 lists the pages; 4.12 puts all UI text in `config/i18n`; 4.13 fixes the look (dark neutral, one accent,
three level colours also told apart by icon and text, numbers in monospace, no animated blur, mobile first).
The first slice covers `/`, `/tx`, `/token/<a>` and `/tokens`. Choices left open: routing, how text reaches the
browser, how wallets are found, and how the browser suite runs without a fork.

## Decision

- **Vite + React, no router library.** Four fixed paths are parsed by `src/lib/router.ts` with the History API.
  The API will serve `apps/web/dist` (deploy slice); in development Vite proxies `/v1` to the API.
- **Text and chain facts are bundled from `config/` at build time** (`config/i18n/*.json` under `web.*`,
  `config/mainnet.json` for chain id, RPC, explorer and the `.qie` suffix). Changing them needs a rebuild but no
  code edit; the API keeps wording warnings and verdicts itself (`?lang=`), so one switch changes both.
- **Examples are built from config addresses** (the QIEDEX router and QUSDC), not typed into the page.
- **Wallets:** EIP-6963 discovery for 300 ms, then `window.ethereum`; only `data:` icons are shown; the chain is
  switched with `wallet_switchEthereumChain` and added with `wallet_addEthereumChain` on error 4902. A wallet only
  fills the "from" field; every page works without one.
- **Third-party strings** (token names and symbols, revert reasons) are rendered as React text nodes only; there is
  no raw HTML anywhere in the app, and a browser test feeds a markup-shaped symbol to prove it.
- **Fonts are self-hosted** from `@fontsource-variable` packages (Hanken Grotesk, JetBrains Mono); no CDN, no
  analytics. Icons are one authored SVG set instead of an icon dependency.
- **Home box:** addresses go to `/token/<a>` and calldata to `/tx`. Transaction hashes and `.qie` names are
  recognised but answered with a plain "not available yet" until approvals (P3a) and transaction lookup exist;
  then an address with no code will go to `/approvals/<a>`.
- **Browser suite:** `e2e/smoke.spec.ts` against `vite preview`, with `/v1/*` answered from hand-written
  fixtures in the API's response shapes (labelled as such in each file) and worded from `config/i18n` like the
  API does. Fork-backed end-to-end runs belong to the full e2e slice (P4a).

## Consequences

- The web bundle carries both message files (a few kB gzipped).
- Response types in `apps/web/src/lib/api.ts` mirror the API by hand; a shape change in the API needs the same
  change there (the SDK slice may later share the types).

## Rollback

The app is static and talks only to `/v1`; any page can be replaced without touching the API.
