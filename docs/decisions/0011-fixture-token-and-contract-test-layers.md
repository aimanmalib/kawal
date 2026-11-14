# 0011. Fixture token rules and the contract test layers

- Status: accepted
- Date: 2026-11-15

## Context

PRD 4.3 D asks for `KawalFixtureToken`, a clearly labelled test token deployed twice on mainnet ("Tax": 15%
transfer tax, deployer exempt; "Trap": transfers into its pool blocked except from `canSell`), with two lists fixed
in the constructor: `canReceiveFromPair` (KawalRouter, demo wallet, deployer: "outsiders cannot buy or hold it at
all") and `canSell` (deployer only). It does not say how the token finds its pool, where the tax goes, or how
"cannot hold at all" is enforced. PRD 4.15 asks for fuzz, invariant and fork tests and line coverage of
`contracts/src` of at least 95%, reported in `docs/MEASURED.md` by a script.

## Decision

- **One contract, two deployments.** `KawalFixtureToken(name, symbol, taxBps, supply, factory, wqie, receivers,
  sellers)`; the trap deployment passes `taxBps = 0`. Both deployments carry both lists, as the PRD says.
- **The pool is found by the token.** The constructor reads `factory.getPair(token, WQIE)` and creates the pair when
  it does not exist yet (a V2 factory never calls the token while creating a pair). The result is the immutable
  `PAIR`. Liquidity is added after deployment.
- **Receive rule on every transfer.** A transfer into `PAIR` needs the sender on `canSell` (`SellBlocked`); a
  transfer to anyone else needs the receiver on `canReceiveFromPair` (`ReceiveBlocked`). Applying the receive list to
  every transfer, not only transfers out of the pool, is what makes "cannot hold it at all" true: a listed holder
  cannot hand tokens to an outsider either. The PRD name of the list is kept.
- **Deployer.** `DEPLOYER = msg.sender` is added to both lists by the constructor, so it can add liquidity and take
  it out (`removeLiquidity` paying straight to the deployer, or `pair.burn`; `removeLiquidityETH` routes tokens
  through the DEX router, which is not listed, so it is not used). Transfers from or to the deployer are not taxed.
- **Tax is burned**, rounded down, not sent to anyone: the token has no owner, no collector and no setter, which
  keeps it inside K5 (no owner, no admin, no fees for us). The constructor refuses a tax above 50%.
- **Test layers.** Unit tests on the mock DEX (`test/unit`), fuzz tests inside those files, a Foundry invariant
  suite (`test/invariant`: random buys, sells and swaps over plain, taxed, trapped, no-return and fixture tokens,
  random guards and recipients; the invariant is "KawalRouter holds no QIE, WQIE, token or DEX approval after any
  call"; 64 runs × 40 calls in the gate, raise with `FOUNDRY_INVARIANT_RUNS`), and fork tests (`test/fork`) that
  deploy KawalRouter and both fixtures on a local fork, wired from `config/mainnet.json`, at a pinned block (the
  spike block; `FORK_BLOCK` overrides) and at the latest block. Fork tests need network and stay out of the gate;
  `scripts/fork-tests.sh` writes `evidence/fork.md`.
- **Coverage report.** `node scripts/measure-coverage.ts` runs `forge coverage` on the offline suites, counts only
  `contracts/src`, and rewrites its own marked section of `docs/MEASURED.md` (other measurement scripts own other
  sections). It exits non-zero below 95% lines.

## Consequences

- The fixture tokens cannot be traded by anyone outside the lists, so a stranger cannot lose money on them; the demo
  wallet can show a successful trapped buy followed by a failed sell, which is the point of the demo.
- Liquidity removal has one supported path (pool pays the deployer directly).
- Forge does not count lines of a constructor that reverts under `expectRevert`; the zero-address branches are
  tested but show as statements/branches below 100% in the report.

## Rollback

The token is a demo fixture with no funds of others at stake: a wrong rule means deploying a new pair of fixtures
and changing `kawal.fixtures` in `config/mainnet.json`.
