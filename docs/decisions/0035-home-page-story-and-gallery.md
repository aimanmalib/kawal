# 0035 — Home page story and gallery of real transactions

- Status: accepted
- Date: 2026-11-24

## Context

The home page opened straight onto a search box. A first-time visitor could not tell who Kawal is for, why a
preview matters, or what an answer looks like on a transaction somebody actually sent. Running a fork for every
visitor just to show examples would waste the preview engine's capacity and count as traffic it is not.

## Decision

1. **Who it is for** (`web.home.who` in both languages): three users, each linked to the page that serves them —
   people who swap on QIEDEX (`/swap`), QIE wallets and dApps through the SDK and HTTP API (`/docs#sdk`), and AI
   agents through the MCP server (`/docs#mcp`).
2. **One sourced real-world case.** Sushi's RouteProcessor2 post-mortem, published 18 April 2023
   (https://www.sushi.com/blog/routeprocessor2-post-mortem, read 24 November 2026). The page states only what the
   post-mortem says: a flaw in a newly deployed router let anyone move tokens out of wallets that had approved it;
   about 1,800 WETH left a single wallet within seconds; the contract could not be paused and Sushi could not revoke
   the approvals for its users. The link and its date are in `config/gallery.json` `homeStory`.
3. **Gallery** (`web.home.gallery`): three transactions other people sent on QIE mainnet, listed in
   `config/gallery.json` `homeGallery[]` as `{hash, label, kind}`. `scripts/render-home-gallery.ts` reads each one
   from the RPC, previews the same call again on the live site in English and Malay (every request carries the
   internal header, so none is counted in `/stats`), refuses any transaction sent by the project's own wallets, and
   writes `apps/web/public/gallery/home.json`. The page reads that file; a card opens `/tx` with the form filled
   and the saved answer shown, and the visitor can press Preview to run it on today's chain.
4. **Which transactions.** Picked from the explorer on 24 November 2026:
   - a QIEDEX `swapExactTokensForTokens` (`0xbc2dd7f2…`). Every recent QIEDEX swap carries a deadline that has
     passed, so the honest answer today is "would fail: QiedexRouter: EXPIRED". It stays: it shows Kawal stopping a
     stale transaction before it costs more than gas.
   - a QIELend `borrow` of 100 QUSDC (`0x046bc32b…`), which still goes through.
   - an unlimited wUSDC.eth approval to the QIEDEX router (`0x59a97c49…`), which raises the unlimited-approval
     warning.
   The plan asked for a third card on a verified contract from another project. The recently verified contracts on
   QIE with traffic, other than QIE's own and Kawal's, belong to other hackathon entries; featuring one would name a
   competing entry on our home page, so the approval card uses the QIEDEX router instead.

## Consequences

- The saved answers age. They show the block they were read at; re-run the script to refresh them. A unit test
  fails when `homeGallery` and the saved file disagree, or when a card lacks text in either language.
- Undo: remove `<HomeGallery />` / `<HomeWho />` from `apps/web/src/pages/Home.tsx`; the rest of the site does not
  depend on them.
