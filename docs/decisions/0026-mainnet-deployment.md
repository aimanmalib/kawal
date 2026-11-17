# 0026 — Mainnet deployment run and source verification

Date: 2026-11-17. Status: accepted.

## Context

Decision 0012 rehearsed `Deploy.s.sol` and `Evidence.s.sol` on a local fork and left the mainnet run to a later
slice. The mainnet run sends real transactions once, with the project's three wallets, so it has to be hard to run
twice by mistake, safe to resume after a stop half way, and it must keep the private keys off every command line
and log. The public evidence must be readable without trusting this repository: every contract verified on the
QIE explorer, every transaction listed with its receipt status.

## Decision

- **`scripts/deploy-contracts.sh --mainnet`** runs the same steps as the rehearsal through a shared helper
  (`scripts/lib/contracts-flow.sh`, also used by `scripts/contracts-dry-run.sh`), so mainnet gets exactly what was
  rehearsed. Keys are read from files at run time and reach forge only through the environment; wallet addresses
  come from `kawal.internalWallets` in the config, so the run cannot use a wallet the usage counts would mistake for
  a user. It refuses to deploy when the config already has a router.
- **Resumable.** Each finished step leaves a file in a private work folder outside the repository (deployed
  addresses, evidence logs, balances, the team transfer). A second run reuses those files and only rewrites
  `config/mainnet.json` and `evidence/mainnet.md`; nothing is deployed or sent again.
- **Team wallet transfer.** The one-off transfer of 2 QIE to the team's submission wallet (plan 4.17) is a small
  forge script (`script/Transfer.s.sol`), so it is listed in the evidence like every other transaction and, again,
  the key stays in the environment.
- **Config.** The run writes `kawal.router`, `attest`, `lens`, `fixtures`, `routerBlock` (block of the router's
  creation, where usage counting starts) and `kawal.evidence` (guarded = scenario 1, the buy that went through;
  rejected = scenario 3, the trap fixture refused by the trial sell). Only the `kawal` block is rewritten, keeping
  the file's layout.
- **Verification.** `scripts/verify-contracts.sh` publishes the source of every contract in the `kawal` block on
  the explorer (Blockscout verifier), with constructor arguments read back from each creation transaction after
  checking that its creation code matches this build. It skips contracts that are already verified.
- **Observed on chain.** The refused calls carry a fixed gas limit (802,300 for the router calls); their receipts on
  QIE report exactly half of the limit as gas used, while the trace of the call spent less (198,113 for the tax
  fixture). The revert data is the expected custom error (`TaxTooHigh(1500, 500)`, `SellProbeFailed()`). The
  evidence file says so, so readers do not mistake the round figure for an out-of-gas failure.

## Consequences

- The contracts are live and verified; `/swap` opens because the config now has a router (decision 0013 kept it
  closed until then).
- A contract fault found later is handled by closing `/swap` in the config and deploying a new version with a new
  decision, never by changing the deployed one (they have no owner).
- The public texts that still describe the contracts as "not deployed yet" are rewritten in the next slice, together
  with the swap measurements and attestations.
