# Claim check run

`node scripts/check-claims.mjs` run against QIE mainnet on 2026-11-30 21:46 UTC, at commit
`441787759e0f529b085032cd0b7aa885915dec94` (the commit then live on the site, as its `version.json` line shows), with Node
v22.23.1 and nothing installed. It read every address, transaction hash and expected number from `config/mainnet.json`,
`README.md` and `docs/MEASURED.md`, took 53 s and exited 0. The `GuardedSwap` events are read in spans of 2,000 blocks
from `routerBlock`, so a later run reads more blocks and may count more events.

```text
Kawal claim check against QIE mainnet; values read from config/mainnet.json, README.md and docs/MEASURED.md
✓ 1 code       router 0xf1Cb8268B40Cc6cb11B5eaa1D2A2c0489600C17A: 9611 bytes of code (rpc1mainnet.qie.digital)
✓ 1 code       attest 0x8EcF03f81E14838Ba091eb99c0b535FA172FdDB7: 1607 bytes of code (rpc1mainnet.qie.digital)
✓ 1 code       lens 0xe4Ac4F36bF64d9D3B5Bd0F0852433992D8f9B1C9: 5618 bytes of code (rpc1mainnet.qie.digital)
✓ 1 code       plans 0x52897ccd297F936386023dEE270b5EA0a3EC03C8: 2002 bytes of code (rpc1mainnet.qie.digital)
✓ 2 verified   router: source verified as KawalRouter on mainnet.qie.digital
✓ 2 verified   attest: source verified as KawalAttest on mainnet.qie.digital
✓ 2 verified   lens: source verified as KawalLens on mainnet.qie.digital
✓ 2 verified   plans: source verified as KawalPlans on mainnet.qie.digital
✓ 3 receipt    refused buy 0xf718d738…6c9ba4: status 0x0 (want 0x0) in block 11969185, sent to KawalRouter
✓ 3 receipt    refused buy 0x048c5edc…d83c65: status 0x0 (want 0x0) in block 11969190, sent to KawalRouter
✓ 3 receipt    guarded buy 0xc392bd3c…fa502c: status 0x1 (want 0x1) in block 11969180, sent to KawalRouter
✓ 4 swaps      35 GuardedSwap events in blocks 11969166 to 12290804 (README: 33 went through by 29 Nov, 35 now); 35 from the 5 wallets in config internalWallets, 0 from other wallets
✓ 5 site       https://kawal.sasateguh.com/version.json answered: {"commit":"441787759e0f529b085032cd0b7aa885915dec94","tag":"4417877-202611302141"}
✓ 5 mcp        tools/list on https://kawal.sasateguh.com/mcp: 9 tools (README: 9): kawal_simulate_transaction, kawal_check_token, kawal_list_approvals, kawal_lend_health, kawal_network_status, kawal_guarded_swap_quote, kawal_revoke_approvals, kawal_token_attestation, kawal_plans
✓ 6 tests      README badge says 755 tests; docs/MEASURED.md "Tests" says 755 passed
15 of 15 checks passed
```

The first recorded run, at `c3ba89c` (the commit that added the script, 21:28 UTC), also passed 15 of 15; the test
badge then said 746, before the pay-per-call and claim-check tests were counted. The explorer check depends on
`mainnet.qie.digital` being up: shortly before that first run its API answered HTTP 502 or timed out, and the four
"2 verified" lines of an earlier attempt failed with that error. That is the explorer, not the contracts; run the
command again later.
