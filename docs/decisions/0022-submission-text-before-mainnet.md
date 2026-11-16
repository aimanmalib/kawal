# 0022 — Submission text before the contracts are on mainnet

Date: 2026-11-16. Status: accepted.

## Context

PRD 8.2 gives the Description of the event form with slots for the router and attestation addresses, the number of
tokens checked and attested on chain, and the number of tests. Version 1 of the submission material (`docs/hantar/`,
README, `docs/SECURITY.md`) is due before the contracts can be deployed: the deployer wallet is not funded yet. The
gate refuses any `(TBD-` slot left in `docs/hantar/HANTAR.md`. The style check for public text also refuses words of
five or more capital letters, which hits the names `QIEDEX` and `QUSDC` in prose.

## Decision

- The Description says what is true today: the live app reads QIE mainnet; 16 tokens checked and 50 transactions
  previewed (from `docs/MEASURED.md`); the contracts pass 81 tests with 100% line coverage and their mainnet addresses
  appear on `/judge` once deployed. Nothing claims an attestation or a contract on mainnet.
- When the contracts are deployed, the same commit that fills `config/mainnet.json` `kawal.*` rewrites that paragraph
  in `docs/hantar/HANTAR.md`, the contract line and "Mainnet evidence" in `README.md`, and the "Contracts verified"
  row of the `docs/SECURITY.md` checklist, using the hashes in `evidence/mainnet.md`.
- The last sentence of the Description is the short AI statement of PRD 8.2. The longer one is used only after the
  owner has tested the live app on mainnet themselves.
- Prose spells the exchange "Qiedex" (as in 0012). Token symbols are written as code (`QUSDC`), where the check does
  not apply. Code, config keys and the app keep their own spelling.
- The 90-day milestones in the README name what is counted; the target numbers are set on submission day from the
  real use measured by then (PRD 8.3: five times, rounded), not guessed now.
- Submission images are taken from the live app by `scripts/render-gallery.ts` (settings in `config/gallery.json`),
  with requests marked internal so they are not counted in `/stats`.

## Consequences

The form text is honest at any point before the deployment, and one known commit updates it after. If the contracts
never reach mainnet, the text stays true and the README "Limitations" already says so.
