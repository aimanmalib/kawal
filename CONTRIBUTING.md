# Contributing to Kawal

Thank you for taking the time to help. Kawal is a small project; issues and pull requests are read by one person,
so short, focused changes are the easiest to review.

## Before you start

- Bugs and ideas: open an issue with the templates in this repository. For a bug, include the page or API call,
  the transaction or token address, and the block number if you have one.
- Security problems: do not open a public issue. Use GitHub's "Report a vulnerability" (private advisory) on this
  repository. What Kawal checks and what it does not is written down in [`docs/SECURITY.md`](docs/SECURITY.md).
- Please follow the [code of conduct](CODE_OF_CONDUCT.md).

## Set up

Needs Node 22 (see [`.nvmrc`](.nvmrc)), pnpm and Foundry.

```sh
pnpm install
pnpm gate                    # lint, types, offline tests, contract tests, translation keys
pnpm e2e                     # browser tests (WebKit iPhone 13 and Chromium)
bash scripts/fork-tests.sh   # contract tests on a fork of QIE mainnet (needs network)
```

`pnpm gate` is exactly what CI runs on every push and pull request
([`.github/workflows/ci.yml`](.github/workflows/ci.yml)). It needs no network beyond installing packages: API tests
use recorded fixtures.

## Ground rules for changes

- **Settings live in [`config/`](config), not in code.** Addresses, rules, limits and texts are read from there.
- **Every user-facing text exists in English and Malay** (`config/i18n`); the gate checks that both have the same keys.
- **Contracts are immutable.** No owner, proxy, admin function or fee, and `evm_version = "shanghai"`. A contract bug
  is fixed with a new contract and a config switch, never in place.
- **Numbers in documents come from a script.** If you change a number in the README, the pitch or the submission
  text, change the `scripts/measure-*.ts` output in [`docs/MEASURED.md`](docs/MEASURED.md) instead.
- **Design decisions get a short record** in [`docs/decisions/`](docs/decisions) and one row in
  [`docs/DECISIONS.md`](docs/DECISIONS.md).
- Add a test with every fix. It should fail on the old code.

## Pull requests

Keep one change per pull request, run `pnpm gate` before you push, and fill in the template. Commit messages are
plain English and say what changed for the user.

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
