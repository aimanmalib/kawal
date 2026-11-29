# List QIE Wallet first and name `.qie` names as QIE ID

- Status: accepted
- Date: 2026-11-29

## Context

The event page gives bonus points to projects that integrate "QIE Wallet, QIE, QIE ID, QIEDEX, Oracles". On
29 Nov 2026 its "QIE ID" card stopped linking to QIE Pass and now links to https://id.qie.digital/, QIE's name
service: "The identity layer of Web3. Mint a .qie ID, verify once, or resell QIE IDs". Kawal has read `.qie` names
since the approvals page was built, but called them only ".qie names", and it found QIE Wallet the same way as any
other wallet, without saying so.

Measured the same day:

- QIE ID's app pays into `0x15a98EC8E602EA40B186A51755EAb362D0AE7b51`; that contract's `zoneAddress()` returns
  `0x9aab56e7727af53A3131985BFB16d845319b7bdc`, the zone contract in `config/mainnet.json` `names.registry`
  (`apps/api/test/live/qie-id.live.test.ts`).
- The QIE Wallet browser extension (4.2.5) announces itself through EIP-6963 with the name "QIE Wallet" and the id
  `me.qiewallet`, and also sets `window.qie`.

## Decision

- `config/mainnet.json` holds `names.product`, `names.app`, `names.paymentContract` and a `qieWallet` block (name,
  EIP-6963 id, download link); the code reads them.
- Wallet discovery keeps each wallet's EIP-6963 id and lists QIE Wallet first, with a "QIE's own wallet" tag. With no
  announcement it falls back to `window.qie`, then `window.ethereum`. With no wallet at all, the note links to QIE
  Wallet.
- The README, the submission Description, the deck and the docs page name `.qie` names as QIE ID and list the five
  bonus components.

## Consequences

If QIE ID moves to another zone contract, the live test fails and `names.registry` has to change with it. Nothing
else changes for people without QIE Wallet: every other wallet still connects as before.
