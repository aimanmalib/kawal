# 0002. Mainnet spike findings and Solidity dependencies

- Status: accepted
- Date: 2026-11-15

## Context

Before writing contracts, a read-only spike (`contracts/test/spike/`, run by `scripts/spike.sh`, output in
`evidence/spike.md`) checked every address and interface in `config/mainnet.json` on a fork of QIE mainnet.
All planned facts held (router `WETH()` = WQIE, factory wiring, 0.3% fee formula, 8-decimal oracle feeds, lending
markets' `underlying()`, read-only name lookups, Shanghai opcodes). Three findings change how later work is done.

## Findings and decisions

1. **WETH and WBNB have no WQIE pair on QIEDEX.** They trade only against QUSDC. Paths for them are 3 tokens
   (`WQIE → QUSDC → WETH`). Contracts already allow 2- or 3-token paths; the swap page and quotes must build the
   3-token path for these tokens. The spike asserts every oracle-priced token is reachable directly or via one stable.
2. **The canonical CREATE2 deployer is absent on mainnet, but Foundry injects it into every fork.** A deploy script
   that uses salted `new` would pass on a fork and fail on mainnet. Decision: deploy scripts use plain `CREATE`
   (no salt). Checks for absent canonical contracts ask the RPC (`eth_getCode`), never the fork EVM.
3. **Oracle feeds update at different rates.** At the spike block the QIE feed was about 9.5 hours old while BTC,
   ETH, SOL, XRP and BNB were minutes old. Staleness limits stay in configuration, and the guarded swap's
   `maxOracleAge` must be chosen per call, not fixed in code.

Also recorded: stable tokens used for USD 1.00 pricing are QUSDC, wUSDC.eth and wUSDT.eth (6 decimals each), all
paired with WQIE; addresses live in `config/mainnet.json`.

## Solidity dependencies

OpenZeppelin Contracts (5.6.1) and forge-std (git tag v1.17.0, resolved to a commit) are declared in the root
`package.json` and pinned in `pnpm-lock.yaml`; Foundry finds them through remappings into `node_modules`. This
avoids git submodules, so a plain source archive of the repo builds after `pnpm install`.

## Rollback

If a dependency must change, update the pin in `package.json` and the lockfile; no vendored copies exist.
