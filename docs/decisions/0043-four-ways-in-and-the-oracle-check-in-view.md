# Four ways into /judge, the oracle check in view, and a new-user guide

- Status: accepted
- Date: 2026-11-25

## Context

`/judge` opened with ten numbered checks. A judge with three minutes and a judge who wants to read the contracts
start in different places, and neither could see that choice before scrolling. The QIE Oracle price check is one of
the router's four on-chain guards, yet the page only named it: nothing showed the lines that run it, the feed it
reads, or a mainnet swap in which it ran. A first-time user had no short walkthrough outside the site itself.

## Decision

1. `/judge` starts with four ways in, from `config/judge.json` `paths`: A Watch (the demo video, the slides),
   B Check without a wallet (the example preview that runs as it opens, the token board, the refused buys), C Try it
   (`/swap`, `/tx`) and D Read the code (the repository, the verified contracts, the oracle check). Text in English
   and Malay under `web.judge.paths`. Letters name the routes so the guide and the pitch can refer to them; they are
   a list of choices, not a sequence.
2. A new step, "How the QIE Oracle guards a swap", between the refused buys and the contracts. It quotes
   `_checkOracle` from `contracts/src/KawalRouter.sol` as committed (bundled as text, cut by function name, so the
   quote cannot drift from the file); the explorer's verified source for the router is the same file, byte for
   byte (checked on 25 Nov through the explorer API). It links the explorer's contract tab and the same lines in
   the repository, lists the feeds from `config/mainnet.json`, and links the guarded buy in
   `kawal.evidence.guarded`. The title says "a swap", not "every swap": the check runs only when the token has a
   feed or is a stable, and the API turns it off otherwise.
3. Numbers on that step come from a new MEASURED section written by `scripts/measure-oracle.ts`, which reads the
   chain: `feedOf` for each priced token, `isStable` for each stable, and the guarded buy's calldata (the limit it was
   signed with) and `GuardedSwap` event (the shortfall the router measured). Decoding is by hand in
   `scripts/lib/oracle-evidence.ts`, tested on that buy's real calldata and log.
4. `docs/GUIDE.md` and `docs/GUIDE.ms.md`: five steps (paste, read the preview, check a token, swap through the
   router, check approvals) with screenshots of the live site in WebKit at iPhone 13 size, made by
   `scripts/render-guide.ts`. Linked from the README and the site footer (`config/judge.json` `guide`, per language).
5. The home page's oracle sentence links to `/judge#oracle`; `/judge` scrolls to a `#step` after it renders,
   because in-app navigation lands before the step exists.

## Consequences

- The Docker build now copies `contracts/src/KawalRouter.sol` (the web bundle quotes it).
- No contract changes and no new transactions: the panel reads what is already on chain.
- The guide links and the footer link point at the repository, which answers 404 until it is public.
- Undo: drop `paths`/`oracle`/`guide` from `config/judge.json` and the two components; the section in MEASURED stays
  harmless.
