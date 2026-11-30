# Changelog

All notable changes to Kawal are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and versions follow [Semantic Versioning](https://semver.org/). Numbers below come from [`docs/MEASURED.md`](docs/MEASURED.md).

## [0.1.0] - unreleased

First version, built for QIE Mainnet Hackathon 3.0. It is tagged when the repository becomes public.

### Added

- Contracts on QIE mainnet (chain 1990), source verified on the explorer, no owner, no proxy and no fee:
  `KawalRouter` (guarded Qiedex swaps with a minimum output, a tax limit, a QIE Oracle price check and a trial
  sale in the same transaction), `KawalAttest` (permissionless token attestations) and `KawalLens` (read only).
  Addresses: [`config/mainnet.json`](config/mainnet.json).
- API (`apps/api`): transaction preview on a fresh fork of QIE mainnet, token check (buy, transfer, sell),
  guarded swap quotes, approvals, QIELend positions, Watch with web feed and signed webhooks, `/v1/stats`,
  `/v1/plans`, OpenAPI description, an MCP endpoint for AI agents whose tools never sign (a swap quote and approval
  revokes come back unsigned), and an SVG verdict badge other sites can embed
  ([decision 0070](docs/decisions/0070-agent-tools-badge-and-cli.md)).
- Web app (`apps/web`) in English and Malay: `/tx`, `/token`, `/tokens`, `/swap`, `/approvals`, `/lend`, `/watch`,
  `/judge`, `/pitch`, `/stats`, `/status` and `/docs`.
- SDK `kawal-sdk` 0.1.0 (`packages/sdk`): API client, an EIP-1193 provider wrapper that fails open after 15 s,
  a typed QIE mainnet registry and the `kawal` command (`kawal check`, `kawal preview`), which `npx` runs from the
  tarball. Served as a tarball from the live site; no npm package.
- Daily on-chain attestation of the token board.
- Pitch deck from one source, `deck/kandungan.json` (Malay copy `deck/kandungan.ms.json`): `/pitch` renders it and
  the deck engine prints it to [`docs/deck.pdf`](docs/deck.pdf) ([decision 0045](docs/decisions/0045-one-deck-source-for-pitch-and-pdf.md)).
- Offline test gate (`pnpm gate`) and this repository's CI workflow, which runs the same gate and packs the SDK.

[0.1.0]: https://github.com/aimanmalib/kawal
