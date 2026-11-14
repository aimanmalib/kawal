#!/usr/bin/env bash
# Runs the fork suites (contracts/test/fork): KawalRouter and both fixture tokens deployed on a local fork of QIE
# mainnet, once at a pinned block and once at the latest block, and writes evidence/fork.md.
# Needs network access to a QIE RPC. Nothing is sent to mainnet. Optional: QIE_RPC_URL, FORK_BLOCK (override the pin).
set -euo pipefail

cd "$(dirname "$0")/.."
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE
. scripts/lib/forge-evidence.sh

forge_evidence 'test/fork/**' evidence/fork.md "Fork tests (local fork of mainnet)" \
  "KawalRouter and the two fixture tokens are deployed on a local fork and run the scenarios of the evidence script: a guarded buy and sell of QUSDC, a refused minimum, a refused taxed buy, a refused trial sell and a trapped token. Nothing is sent to mainnet."
