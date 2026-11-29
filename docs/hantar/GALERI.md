# Gallery

Screenshots of the live app at https://kawal.sasateguh.com, 1280×800, in English. Written by
`node scripts/render-gallery.ts` (settings in `config/gallery.json`); its requests are marked internal and are not
counted in `/stats`. The two swap shots ask for quotes as the project's demo wallet through a stand-in wallet that
cannot sign, so nothing is sent.

| # | File | Caption |
|---|---|---|
| 1 | `img/01-home.png` | Kawal: know what a transaction will do before you sign it on QIE. |
| 2 | `img/02-preview.png` | A preview of an unlimited approval to a wallet address, with two warnings in plain words. |
| 3 | `img/03-tokens.png` | Every token with a QIE Dex pair, checked by a real buy and sell on a copy of QIE mainnet. |
| 4 | `img/04-token.png` | One token report (the first on the board): what each step of the round trip did, facts read from the contract, and the block it ran at. |
| 5 | `img/05-judge.png` | `/judge`: nine checks a judge can confirm on QIE mainnet in five minutes. |
| 6 | `img/06-swap.png` | A guarded swap quote: what should arrive, and the limits `KawalRouter` will enforce on chain. |
| 7 | `img/07-swap-refused.png` | A buy of the project's own trap test token: the quote says before signing that the router will refuse it. |
| 8 | `img/architecture.png` | How the parts fit: web app, API with a local fork of QIE mainnet, contracts, watcher. |
| 9 | `img/logo.png` | The Kawal mark, 512×512. |
