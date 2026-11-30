# GoPlus and honeypot.is on QIE (chain 1990)

The Description says that GoPlus and honeypot.is do not support chain 1990. Both were asked through their public APIs
on 2026-11-30 at 18:19 UTC about QUSDC on QIE mainnet (`0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5`), with USDC on
Ethereum (chain 1, `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48`) as a control that both services do answer.

| Request | Answer |
| --- | --- |
| `GET https://api.gopluslabs.io/api/v1/supported_chains` | `code` 1, 46 chains, none with id 1990 |
| `GET https://api.gopluslabs.io/api/v1/token_security/1990?contract_addresses=<QUSDC>` | `{"code":2022,"message":"The main chain is not supported","result":null}` |
| `GET https://api.gopluslabs.io/api/v1/token_security/1?contract_addresses=<USDC>` (control) | `{"code":1,"message":"OK", …}` with the token's report |
| `GET https://api.honeypot.is/v2/IsHoneypot?address=<QUSDC>&chainID=1990` | HTTP 400, `{"code":400,"error":"Invalid chain"}` |
| `GET https://api.honeypot.is/v2/IsHoneypot?address=<USDC>&chainID=1` (control) | HTTP 200 |

To check again, send the same requests; a service that adds QIE later will answer the 1990 requests like the controls.
