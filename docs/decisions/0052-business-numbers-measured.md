# Business Potential quotes measured demand, integration size and free limits, with no price

- Status: accepted
- Date: 2026-11-26

## Context

The Business Potential slide and the README listed who might use Kawal and said a paid API would follow the beta,
but gave no number: nothing showed that the need is real on QIE today, what an integration costs, or what the free
tier includes. A price for the paid API is the owner's decision and has not been made.

## Decision

`scripts/measure-business.ts` writes a `measure-business` section of `docs/MEASURED.md` from three sources:

- the live token board (`/v1/tokens`, read with the internal header): tokens counted once per reason code, the
  project's own test tokens left out. "Could not be bought" = a token with `emptyPool`, `noPool` or `buyFailed`.
  "One holder above the threshold" = the `topHolder` code, the largest holder other than the pool and the burn
  addresses above `tokenCheck.verdict.topHolderBps`. Each count carries its date, because the board is rebuilt
  from the chain.
- the files in `examples/`: lines of code, blank lines and whole-line comments not counted; and a search of the
  examples and the SDK source for API keys, bearer tokens and client secrets.
- the per-IP limits in `config/limits.json`, which are what the free beta includes.

Slide 8 of the deck (English and Malay) and a new README section `## Business` quote these numbers. A deck test
checks that every number on slide 8 appears in that section and that the slide names no price. The paid API is
described by what it would change (higher limits for wallets and dApps); "pricing after the beta" stays.

## Consequences

The counts move when the board is rebuilt, so the section is measured again with the other `measure-*` scripts
before submission, and the deck is printed again from it. Adding an example changes the integration line count.
