# Daily on-chain attestation of the token board, shown on every token page

- Status: accepted
- Date: 2026-11-25

## Context

The attester wallet published the token board's verdicts to `KawalAttest` once, on 17 Nov. Nothing on the site
read them back: a visitor could not see that a verdict was on chain, and six of those verdicts were later found
wrong (ADR 0040) while the chain still held them as the latest. `scripts/attest-tokens.sh` could only be run by
hand, wrote its evidence into the repository, and would send every token again even when its report had not changed.

## Decision

1. **A daily job.** `deploy/attest-daily.sh` runs `scripts/attest-tokens.sh --mainnet` once per UTC day from
   cron, in a new work folder per day outside the repository. A finished day is not run again; the evidence goes to
   the work folder, so the checkout stays clean. The contracts do not change.
2. **Stops before sending.** The run refuses to start without a stop-switch file name, and sends nothing while that
   file exists (checked again right before every batch; exit 5). Below `config/limits.json`
   `attest.minBalanceQie` it stops with one funding reminder a day (`attest.topUpQie` asked for).
3. **No blind resend.** Before each batch an intent file is written. A run that finds an intent without a finished
   batch asks the chain (`latest(attester, token)`) whether the batch landed; if it did not, the run stops and names
   the file, instead of sending again.
4. **Nothing new, nothing sent.** A token whose report is already its latest attestation (same block, or an
   attestation from a later block, which the contract would refuse) is set aside.
5. **Shown on the site.** The API reads `Attested` events of the attester wallet from `kawal.attestBlock` (new in
   `config/mainnet.json`) in `stats.logChunkBlocks` spans, then only new blocks every `attest.refreshSeconds`.
   Readers never wait for the chain. `GET /v1/token/<a>` adds `attestation` (null when none); `GET /v1/tokens` adds
   `attested` per token and `attestations` totals. The token page shows "Attested on chain at block N" linked to
   the transaction, and when that attestation is of an older check, which verdict it recorded. The board shows the
   totals and the block per token.
6. **Measured.** `scripts/measure-attestations.ts` counts attestations, transactions, tokens and UTC days into
   `docs/MEASURED.md`. Every attestation is the project's own transaction: internal, not user activity.

The first daily run (25 Nov) is kept as `evidence/attestations-2026-11-25.md`; `evidence/attestations.md` stays
the 17 Nov run that `scripts/measure-mainnet.ts` counts. Later daily runs keep their evidence in their work folder,
and the chain is the record (`measure-attestations`).

`attestation` is an HTTP-only field: `scripts/lib/attest-plan.py` removes it before recomputing a report hash.

## Consequences

- About one transaction per token per day from the attester wallet (72,104 gas each on 17 Nov).
- If the API cannot read the logs, pages show no attestation line rather than an error.
- Undo: remove the cron line; the site keeps showing the attestations already on chain.
