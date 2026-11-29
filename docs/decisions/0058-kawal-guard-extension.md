# Kawal Guard: a browser extension that wraps the page's wallets with wrapProvider

- Status: accepted
- Date: 2026-11-29

## Context

`wrapProvider` already opens Kawal's preview before a wallet sees `eth_sendTransaction`, but only in a dApp whose
developers add it. Review of the entry kept the same objection: no wallet or dApp outside the project uses the
SDK yet, so a person on QIE gets no preview on the dApps they actually use.

## Decision

- `packages/sdk/src/guard.ts` (`installGuard`) wraps every wallet a page can reach: `window.ethereum` and
  `window.qie` (wrapped now if present, and wrapped when the page reads a value a wallet assigns later), and each
  EIP-6963 announcement, which is stopped before the page's listeners and sent again with the wrapped provider and
  the same info. One provider always gets one wrapper. A global a wallet made non-configurable is left alone.
- The extension (`packages/sdk/guard/`: Manifest V3, English and Malay texts, icons from the Kawal logo) runs that
  code as a MAIN-world content script at `document_start` on https pages and localhost. It asks for no
  permissions. The preview call goes from the page to the public API, which already answers cross-origin requests;
  decisions, fail-open after 15 s and the dialog are `wrapProvider`'s.
- `scripts/build-guard.mjs` bundles it with esbuild (readable, not minified) and writes a deterministic zip, which
  the image build serves at `/guard/kawal-guard-<version>.zip`. Downloads are counted like SDK downloads
  (`GET /guard/*` in `limits.json`, never cached by the CDN).
- It lives in the SDK package so it shares the SDK's dependencies and tests, but outside `dist/`, so the SDK
  tarball does not change.

## Consequences

A dApp page with a strict Content-Security-Policy that blocks the API host gets the fail-open notice instead of a
preview; moving the call into the extension's service worker would fix that and needs host permissions. The old
`send`/`sendAsync` methods are not wrapped. Publishing in the Chrome Web Store is a separate step.
