# Pay per call on QIE mainnet

Written by `node scripts/pay-per-call-proof.ts` on 2026-11-30 21:31 UTC (decision 0075). The project's demo wallet
`0x4ddb5933824e9B77aD213eAcCa9F717eDa3B0030` paid 0.01 QUSDC to the plans treasury `0xCda8b7C6eEf9D0AdF352d8DCc818c7F4714ddB2c` in [`0xefa4a02a…`](https://mainnet.qie.digital/tx/0xefa4a02a3cc52162b274cf51c48be71d4eedff54bdcdea121f76b414256921a0) (block 12290367, status success),
then sent two `POST /v1/simulate` calls to https://kawal.sasateguh.com carrying that hash in `x-kawal-payment`. Both wallets are the project's own, and
every request carried the internal header, so `/stats` counts none of it.

| Call | HTTP | `x-kawal-paid` | Answer |
| --- | --- | --- | --- |
| First, paid | 200 | `0xefa4a02a…` | preview, success true |
| Second, same hash | 402 | none | payment_invalid (used) |

A transfer pays for one call: the second use answers 402 with the reason `used`.
