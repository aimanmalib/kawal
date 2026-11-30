# Launch: inviting the QIE community

The owner posts this invitation; nothing here is posted by a machine. Real use is counted on
[/stats](https://kawal.sasateguh.com/stats) and in the "Use so far" table on the home page, where use from outside the
project is shown apart from the project's own wallets, tests and review sessions.

Ready to post: yes (25 Nov 2026, after the second hand check below; the text gained the Kawal Guard line on 29 Nov and "with QIE Wallet too" and the Telegram bot on 30 Nov).
Check the board again on the day of posting: a new red verdict on a token listed by someone else is checked by hand
before the post goes out.

## The invitation (93 words)

```text
I made a free tool for QIE. Paste any QIE Dex token address and it test-buys and test-sells a small amount on a fork of mainnet, then shows the tax at each step and whether you can sell it back. No wallet and no sign-up: kawal.sasateguh.com/tokens or in Telegram: t.me/KawalQIEBot

New: Kawal Guard, a browser extension that shows what a transaction will do before your wallet opens, on any QIE dApp, with QIE Wallet too: kawal.sasateguh.com/docs

It is my QIE Hackathon 3.0 entry. Tell me what breaks and I will fix it. Aiman
```

Before posting: the text passed the submission tool's post check (no raw tags, no unsupported claims), the board at
[/tokens](https://kawal.sasateguh.com/tokens) shows a report for every token, and every red verdict on it was checked by
hand on the same day (below).

## Hand check of every red verdict on the board

Red = "Selling looks blocked or heavily taxed" (verdict 3). Each row was read from `GET /v1/tokens` and
`GET /v1/token/<address>` with the internal header, then checked against the chain by hand: the failing step's revert
reason, the router's quote for the buy and `getReserves()` on the pair at the latest block.

### 25 Nov 2026, reports at blocks 12154826 to 12154852 (22 tokens, 8 red)

| Token | Symbol / name on chain | Step that failed | What the chain shows | Builder's verdict |
|---|---|---|---|---|
| `0x3eb026cbbb1b60212ca9bcc570187b55449559c8` | DD / KUT | buy: `Qiedex: INSUFFICIENT_OUTPUT_AMOUNT`, quote 0 | pair `0x0919326b…5fd4` reserves 1 WQIE : 1 base unit | Red was wrong: empty pool, selling never tried. Fixed by decision 0040. |
| `0x40da2219cfcc5f578adc50ccc51060bf0e4b3cfa` | GLD / Golden | buy: `Qiedex: INSUFFICIENT_OUTPUT_AMOUNT`, quote 0 | pair `0x92fb9a13…d514` reserves 1 WQIE : 1 base unit | Red was wrong: empty pool. Fixed by decision 0040. |
| `0x6472b783bb44f644202604d47b03625b418960aa` | TKK / kill | buy: `Qiedex: INSUFFICIENT_OUTPUT_AMOUNT`, quote 0 | pair `0x0fa36690…dd3d` reserves 1 WQIE : 1 base unit | Red was wrong: empty pool. Fixed by decision 0040. |
| `0x936b7e55de812d912c9581157ce707761fb2ea89` | f11 / Gold | buy: `Qiedex: INSUFFICIENT_OUTPUT_AMOUNT`, quote 0 | pair `0xc30fe897…757b` reserves 1 WQIE : 1 base unit | Red was wrong: empty pool. Fixed by decision 0040. |
| `0x9634c0d5e5303489ed045ed41f1e3436cdaa6f95` | FR / UI | buy: `Qiedex: INSUFFICIENT_OUTPUT_AMOUNT`, quote 0 | pair `0xaf34b5df…c825` reserves 1 WQIE : 1 base unit | Red was wrong: empty pool. Fixed by decision 0040. |
| `0xeca43bbd649bc6346894466c348d539240a57f99` | f11 / qie | buy: `Qiedex: INSUFFICIENT_OUTPUT_AMOUNT`, quote 0 | pair `0x08d8a42c…145e` reserves 1 WQIE : 1 base unit | Red was wrong: empty pool. Fixed by decision 0040. |
| `0x112211d4f62a11a62674cb7dc4173c5dcc7ad12f` | KTRAP / Kawal Fixture Trap (test, do not buy) | buy: `Qiedex: TRANSFER_FAILED` | `KawalFixtureToken` refuses transfers to wallets outside its list (`ReceiveBlocked`) and sales from outside `canSell` | Red is right. Kawal's own test token, labelled "test, do not buy". |
| `0x6945b4dcfba77e97c112eb88a6a3f991b14d59c0` | KTAX / Kawal Fixture Tax (test, do not buy) | buy: `Qiedex: TRANSFER_FAILED` | same contract, 15% transfer tax and the same receive list | Red is right. Kawal's own test token, labelled "test, do not buy". |

### 25 Nov 2026, after decision 0040 went live (commit 5158122), reports at blocks 12155519 to 12155660

`node scripts/measure-tokens.ts` checked all 20 tokens listed by others again (see `docs/MEASURED.md`): 20 "Check
before buying", 0 red. The six empty pools now give the `emptyPool` reason. Red verdicts left on the board: 2, both
Kawal's own test tokens above, labelled "test, do not buy" and shown last. Both are right.

A red verdict found wrong is fixed in the engine or its label first, then the board is checked again; the invitation
waits until every red verdict left on the board is right.
