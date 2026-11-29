# Kawal Guard on official QIE dApps

Recorded on 2026-11-29 between 22:40 and 22:45 UTC (30 Nov in Malaysia) with Kawal Guard 0.1.0, built from this
repository and loaded unpacked in Chromium. Decision 0062.

How: a stand-in wallet was put in each page before it loaded. It answers with one of the project's own addresses
(`0xCda8b7C6eEf9D0AdF352d8DCc818c7F4714ddB2c`, the deployer, which holds enough QIE for these amounts), forwards read
calls to the public QIE RPC, holds no key and counts every request to send. On each dApp the script set up one
transaction, pressed the dApp's own button, waited for Kawal's preview, then pressed Cancel. "Before the wallet" means
the preview was on screen while the wallet had not been asked to send anything; it was still not asked after Cancel.
Nothing was signed or sent. The dApps were not changed in any way.

| dApp | Transaction | Kawal's preview before the wallet | Preview said |
| --- | --- | --- | --- |
| QIE Dex, stake page (`dex.qie.digital/#/stake`) | Stake 0.01 QIE | Yes, after 6 s | Should succeed; −0.010491 QIE for the sender |
| QIE Dex, swap page, Native Swap (`swap.dex.qie.digital/swap`) | Wrap 0.01 QIE into WQIE | Yes, after 7 s | Should succeed; −0.010084 QIE for the sender |
| QIE Bridge (`bridge.qie.digital/bridge`) | Bridge 1 QIE from QIE Mainnet to BSC | Yes, after 8 s | Should succeed; −1.000072 QIE for the sender |

Each preview also carried an information note that the QIE Oracle price was last updated 35 h earlier; the stake and
wrap previews noted that the contract receiving the QIE (the staking contract, WQIE) has no verified source on the explorer.

Screenshots: [`guard/guard-dex-stake.webp`](guard/guard-dex-stake.webp),
[`guard/guard-dex-swap.webp`](guard/guard-dex-swap.webp), [`guard/guard-bridge.webp`](guard/guard-bridge.webp).

Not reached with a stand-in wallet, so not claimed:
- QUSDC Stable (`stable.qie.digital`): "Lock Collateral" stays disabled without WUSDC, which the project's wallets do not hold.
- QIE ID (`id.qie.digital`): a name costs about 84 dollars in QIE, more than the project's wallets hold.
- QIE Dex token creator: the page says token creation works only through MetaMask and stopped at its own form checks.
- QIE Wallet itself: the test wallet was a stand-in, not QIE Wallet. Kawal Guard together with QIE Wallet has not been recorded.
