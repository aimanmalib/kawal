# KawalPlans on QIE mainnet

Read from QIE mainnet with Foundry's `cast` on 2026-11-30 14:48 UTC. The deployment was sent by the project's deployer
wallet and is internal. No plan has been bought yet.

- Contract: [`0x52897ccd297F936386023dEE270b5EA0a3EC03C8`](https://mainnet.qie.digital/address/0x52897ccd297F936386023dEE270b5EA0a3EC03C8),
  source verified on the explorer (`KawalPlans`, solc v0.8.28+commit.7893614a).
- Deployment: [`0x34be78a6…2c500f67`](https://mainnet.qie.digital/tx/0x34be78a62ff75ea4209c678f1130a2f263e484c4ec7a58bcdf74867c2c500f67),
  block 12282245, from the deployer `0xCda8b7C6eEf9D0AdF352d8DCc818c7F4714ddB2c`, 564836 gas, success
  ([`contracts/script/DeployPlans.s.sol`](../contracts/script/DeployPlans.s.sol),
  [decision 0068](../docs/decisions/0068-plans-paid-in-qusdc-on-chain.md)).
- Settings, fixed at deployment and read back:

| Setting | Value |
|---|---|
| `TOKEN()` | `0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5` (QUSDC, 6 decimals) |
| `TREASURY()` | `0xCda8b7C6eEf9D0AdF352d8DCc818c7F4714ddB2c` (the deployer) |
| `PERIOD()` | 2592000 s (30 days) |
| `planCount()` | 3 |
| `price(0)`, `price(1)`, `price(2)` | 0, 25000000 and 250000000 base units: 0, 25 and 250 QUSDC, as in [`config/pricing.json`](../config/pricing.json) |
| `MAX_PERIODS()` | 12 |

- Events since deployment: none, so no plan has been bought.

Repeat any of it:

```sh
RPC=https://rpc1mainnet.qie.digital; P=0x52897ccd297F936386023dEE270b5EA0a3EC03C8
cast call $P 'TREASURY()(address)' --rpc-url $RPC
cast call $P 'price(uint256)(uint256)' 1 --rpc-url $RPC
cast logs --from-block 12282245 --address $P --rpc-url $RPC
```
