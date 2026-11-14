# 0012 — Deploy and evidence scripts, rehearsed on a fork

Date: 2026-11-15. Status: accepted.

## Context

The contracts go to QIE mainnet once (no owner, no upgrade). The deploy order is fixed by the plan (Lens, Attest,
Router, the two fixture tokens, their liquidity), and the public evidence must include swaps that KawalRouter refused,
mined on chain as reverts.

## Decision

- **Shared wiring.** `script/KawalConfig.sol` reads `config/mainnet.json` and holds the deployment plan constants
  (fixture names, tax, supply, 5 QIE per pool, wallet funding, evidence amounts and limits).
  `script/KawalDeployment.sol` holds the deploy steps. Scripts and fork tests use both, so the rehearsal and the tests
  build exactly what mainnet will get. `test/utils/MainnetConfig.sol` is now `Test` + `KawalConfig`.
- **`Deploy.s.sol`** checks the chain id and that the deployer can pay the whole plan before the first transaction
  (2 × 5 QIE liquidity, 3 QIE attester, 2 QIE demo), then deploys and prints `KAWAL_<NAME>=<address>` lines. Keys and
  addresses come from the environment at run time (`KAWAL_DEPLOYER_KEY`, `KAWAL_ATTESTER_ADDRESS`,
  `KAWAL_DEMO_ADDRESS`). LP tokens stay with the deployer.
- **`Evidence.s.sol`** runs one scenario per invocation (`--sig "run(uint8)" 1..4`, `--skip-simulation`): forge
  stops broadcasting at the first reverted transaction, so the refused transaction is always the last of its run.
  Refused calls are low-level calls with a fixed gas limit (800k), which forge records with that limit, so they are
  mined as reverts instead of failing gas estimation. The wrapper checks every receipt status against the expected
  sequence (`1`, `0`, `0`, `1 1 0`) instead of forge's exit code.
- **Rehearsal.** `scripts/contracts-dry-run.sh` starts anvil on a fork of mainnet (loopback, stopped on exit),
  generates throwaway wallets for that run, funds the deployer on the fork, runs both scripts with `--broadcast`
  into a temporary broadcast folder, and writes `evidence/dry-run.md` with every transaction read back from the fork.
  Network needed; not in the offline gate. Offline, `test/unit/Scripts.t.sol` checks the scripts' own guards.

## Consequences

- The mainnet run (next slices) reuses the same scripts and `scripts/lib/broadcast-table.sh` to write
  `evidence/mainnet.md`.
- On a fork of block 11910725 the guarded WQIE→QUSDC buy reported an oracle shortfall of 493 bps, so the evidence uses
  a 1,000 bps band; the default for user swaps is a separate config decision (`/swap` slice).
- Rollback: the scripts deploy new contracts only; nothing existing is touched. A failed mainnet run is resumed by
  deploying what is missing, never by changing a deployed contract.
- Public prose (`docs/SECURITY.md`) spells the DEX "Qiedex": the style check of public text rejects words of five or
  more capital letters. Code, config keys and internal notes keep their own spelling.
