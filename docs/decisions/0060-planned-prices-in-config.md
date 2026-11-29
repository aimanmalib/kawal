# Publish planned prices for the paid API, from config/pricing.json

- Status: accepted
- Date: 2026-11-30

## Context

Decision [0052](0052-business-numbers-measured.md) kept prices off the business slide because a price is the
owner's decision and none had been made. Two independent reviews of the entry then named the missing price as the
main gap in Business Potential; a competitor in the same track shows one. On 29 Nov 2026 the session proposed
Builder 25 QUSDC and Wallet 250 QUSDC a month, free during the beta. On 30 Nov 2026 (00:41 MYT) the owner replied:
"ok buat jelah apapun yg kau rasa ok yg boleh menambahkan peluang kemenangan lagi" (do whatever you judge raises the
chance of winning), which the session took as the go-ahead for the proposal.

## Decision

- `config/pricing.json` holds the plans (price, currency, period, limits multiple, who each is for). Nothing is
  charged during the beta and there is no payment code.
- The README business section and the deck's business slide (English and Malay, so `/pitch` too) quote those values;
  the deck lists the file as a number source. The deck test takes the slide's numbers from `measure-business` or
  from this file, and checks each paid plan is shown in its own currency.
- The measured section of `docs/MEASURED.md` stays free of prices.

## Consequences

Changing a price is an edit of `config/pricing.json`, then the deck is printed again. Taking prices off again means
restoring 0052's wording and test.
