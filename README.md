# Kawal

Know what a transaction will do before you sign it on QIE.

Built for QIE Mainnet Hackathon 3.0 (Developer Infrastructure & Tooling).

## Status

Early build. This repository is being built in the open during the hackathon period. The live app, contract
addresses, mainnet evidence and measured numbers will be added here as each part ships; nothing below claims more
than what exists in this repository today.

Planned parts:

- **Check**: read the facts of a token on QIE mainnet (buy, transfer and sell measured on a fork at a given block).
- **Preview**: show balance changes, approvals and calls of a transaction before it is signed.
- **Enforce**: a swap router on QIE mainnet that cancels a swap on the QIE decentralized exchange that turns out worse than its preview.
- **Watch**: alerts for approvals and changes on addresses you follow, without an account.

How the parts fit: [architecture overview](docs/ARCHITECTURE.md). Design decisions are recorded in [docs/decisions](docs/decisions).

## AI disclosure

I build with AI coding agents (Claude Code) that I run on my own server. The hackathon FAQ encourages AI-assisted
development. The agents write the code, tests and documentation from a written specification, and separate AI review
sessions challenged the design before the build started. I operate and pay for the service and I am responsible for
this project. Details: [docs/hantar/POLISI-AI.md](docs/hantar/POLISI-AI.md).

## License

[MIT](LICENSE)
