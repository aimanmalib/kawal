# Run Kawal with QIE Wallet itself, with a throwaway wallet counted as the project's own

- Status: accepted
- Date: 2026-11-30

## Context

The judging page names QIE Wallet first among the QIE components it rewards. Kawal lists QIE Wallet first when you
connect and Kawal Guard wraps `window.qie`, but every recorded run so far used a stand-in wallet, and the texts said
"not yet with QIE Wallet". An earlier attempt stopped at QIE Wallet's create-wallet screen.

## Decision

- `scripts/qie-wallet-test.ts` drives QIE Wallet 4.2.5 (its Chrome extension, loaded unpacked) with Kawal Guard in
  Chromium, in phases: import a recovery phrase, connect Kawal's `/swap` page, stake on the QIE Dex stake page and
  cancel in Kawal's preview, the same with "Continue to wallet" and a cancel in QIE Wallet's signing screen, and a
  guarded swap of 0.01 QIE for QUSDC signed in QIE Wallet. Only the swap sends a transaction.
- The wallet is a new throwaway one, imported through QIE Wallet's "Import existing wallet" path. The project's
  deployer funds it with a little QIE, and it is added to `config/mainnet.json` `kawal.internalWallets`, so its
  swaps count as the project's own and never as outside use.
- The results, screenshots and transaction hashes are in `evidence/qie-wallet.md`; the texts say what was run and
  what was not (QIE Wallet's phone app, WalletConnect).
- The run showed Guard's dialog without its styles on a page whose Content-Security-Policy allows no inline styles
  (Kawal's own site). The dialog now gives its shadow root a constructed stylesheet, with the `<style>` element only
  for engines without constructed stylesheets; `e2e-guard/guard.spec.ts` checks the look on such a page.

## Consequences

Two guarded swaps from the throwaway wallet are on chain and counted with the project's own. The recovery phrase and
the browser profile stay outside the repository and are deleted after the run. Running the script again needs
QIE Wallet's extension files, a funded wallet and `QIE_WALLET_TEST_PASSWORD`.
