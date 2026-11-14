#!/usr/bin/env bash
# Runs the read-only mainnet spike (contracts/test/spike) on a fork of QIE mainnet and writes evidence/spike.md.
# Needs network access to a QIE RPC. Optional: QIE_RPC_URL (default: first RPC in config/mainnet.json),
# SPIKE_BLOCK (pin a block; default: latest).
set -euo pipefail

cd "$(dirname "$0")/.."
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE
. scripts/lib/forge-evidence.sh

forge_evidence 'test/spike/**' evidence/spike.md "Mainnet spike (read-only)" \
  "Every address and interface in \`config/mainnet.json\` is read on a fork of mainnet; nothing is sent."
