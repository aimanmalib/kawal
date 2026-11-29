# Record Kawal Guard on official QIE dApps with a stand-in wallet, and claim only what was reached

- Status: accepted
- Date: 2026-11-30

## Context

Kawal Guard (decision [0058](0058-kawal-guard-extension.md)) claims the preview opens before the wallet on any dApp
with no change to the dApp. Until now it had been shown on one official page (the QIE Dex stake page). A reviewer
asked for one table across the official QIE dApps, with the failures written down.

## Decision

- Each dApp is driven in Chromium with the unpacked extension and a stand-in wallet injected before the page loads:
  it answers with one of the project's own addresses, forwards reads to the public QIE RPC, holds no key and counts
  every request to send. The script sets up one transaction with the dApp's own controls, presses its button, waits
  for the preview, then presses Cancel. "Before the wallet" means the preview was on screen while no send had been
  requested, and none was requested after Cancel.
- `scripts/guard-on-dapps.ts` runs the three dApps and prints the table; the results are in `evidence/guard-dapps.md`
  with screenshots in `evidence/guard/`: QIE Dex stake, QIE Dex Native
  Swap (wrap) and QIE Bridge reached, each with the preview first. QUSDC Stable, QIE ID and the QIE Dex token creator
  were not reached and are listed as such. Nothing is claimed about QIE Wallet itself.
- The README, `/docs#guard`, slide 4 and the Description quote only the reached dApps.

## Consequences

A dApp that changes its page can break a later run; the table is dated and is not refreshed by the gate. A run with
QIE Wallet would replace the last "not claimed" line.
