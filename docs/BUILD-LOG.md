# Build log

Short, dated notes on what was built and verified. Times are UTC.

## 2026-11-14 — API skeleton and anvil pool

- `apps/api`: Fastify app with health and language routes, validated config loader, English/Malay messages,
  bounded anvil pool (decision 0003).
- Offline suite: `pnpm --filter @kawal/api test` (recorded anvil replies).
- Live suite run once by hand: `pnpm --filter @kawal/api test:live` — two forks of QIE mainnet started from
  `config/mainnet.json`, two parallel jobs reset to the latest block and answered chain id `0x7c6`; the canonical
  CREATE2 deployer address had no code in the fork, as on mainnet. 2 tests passed in 13.9 s.
