# The gate compiles the contracts before the unit tests

- Status: accepted
- Date: 2026-11-26

## Context

`packages/sdk/test/registry.test.ts` checks that the SDK registry (addresses and ABIs) is regenerated from the
current config and the compiled contracts. It reads `contracts/out`, which only exists after `forge build`. The gate
ran the vitest suites first and `forge test` last, so on a clean checkout (CI, or a judge cloning the repository)
that test was skipped: the suite reported one test fewer than on a working copy where the contracts had been built
before, and the claim "N pass on a clean checkout" was not true for the SDK.

## Decision

- `scripts/gerbang-ujian.sh` runs `forge build` in `contracts/` right after the install and before lint, type
  check and the vitest suites. `forge test` still runs at the end, on the build that already exists.
- The gate exports `KAWAL_GATE=1`. With it set, the registry test runs even when `contracts/out` is missing, so a
  missing build fails it instead of skipping it. A bare `pnpm test` outside the gate keeps the old skip.
- `scripts/measure-tests.ts` builds the contracts first in the same way, sets the same flag, records skipped tests
  per suite and in total in `docs/MEASURED.md`, and exits 1 when any test was skipped or failed.
- `apps/api/test/gate-script.test.ts` checks the order of the gate script, so moving the build after the tests
  again fails the offline suite.

## Consequences

The gate takes a few seconds longer on a clean checkout (one compile; `forge test` then reuses it). The test count
in the submission Description is the count of a clean run with nothing skipped. To undo, drop the build step and
the flag; the registry test then skips again on a clean checkout.
