# Counts that grow every day carry their date

- Status: accepted
- Date: 2026-11-26

## Context

The daily attestation job writes the token board's verdicts to `KawalAttest` every day (20 tokens a day since
25 Nov). The submission texts quoted totals of those attestations ("17 token verdicts", "37 attestations"), so each
total was wrong the morning after it was written. The presentation also still described the router record as "one
guarded buy and two refused buys", while `docs/MEASURED.md` counts 35 router calls (33 through, 2 refused).

## Decision

- Submission texts quote the attestation rate with its start date ("20 tokens a day since 25 Nov"), never a bare
  total. The presentation quotes the router counts from `docs/MEASURED.md`.
- `scripts/check-description.mjs` becomes `scripts/check-description.ts` (Node 22 runs TypeScript, as for the other
  measure scripts) with its rules in `scripts/lib/description-check.ts`, covered by `apps/api/test/description-check.test.ts`:
  - the Description's "N tokens a day since D Nov" must match the `measure-attestations` day list in
    `docs/MEASURED.md`: every measured day from D on has N attestations;
  - a count of verdicts, attestations or attested tokens without a date or rate in the same sentence fails in the
    Description, `docs/hantar/PRESENTATION.md` and the deck source (English and Malay), as does the retired
    "One guarded buy" wording.
- The submission file fills the LinkedIn and X fields with the public links already shown on `/judge`
  (`config/team.json`); Telegram and Discord stay empty unless the participant adds them.

## Consequences

A daily count can only be written with its date, so the texts stay true while the job keeps running. If the job
attests a different number of tokens on a later day, the Description check fails until the sentence is reworded.
Reverting: restore the `.mjs` script from history and drop the `tokens attested a day` claim.
