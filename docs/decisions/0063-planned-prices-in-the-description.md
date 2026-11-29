# Quote the planned prices in the Description, checked against config/pricing.json

- Status: accepted
- Date: 2026-11-30

## Context

Decision [0060](0060-planned-prices-in-config.md) published planned prices in the README and the deck, while the
Description only said they were "in the repo". A reviewer scored Business Potential lower for it. The Description
gate (decision [0051](0051-dated-daily-counts.md)) only accepts numbers held in `docs/MEASURED.md`, which stays free
of prices.

## Decision

- `scripts/check-description.ts` passes the plans of `config/pricing.json` to the check: their prices are a second
  number source, and a "Planned prices …" sentence must quote the paid plans' prices in file order.
- The Description quotes the prices in QIE Stable Coin, says nothing is charged during the beta, and states one ask of
  QIE: a talk with the QIE Wallet team about showing the preview in its signing screen.

## Consequences

Changing a price in `config/pricing.json` without the Description fails the gate, as it should.
