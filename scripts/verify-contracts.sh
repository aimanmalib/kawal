#!/usr/bin/env bash
# Publishes the source of every Kawal contract listed in config/mainnet.json ("kawal") on the QIE explorer
# (Blockscout) and checks that the explorer reports it as verified. Constructor arguments are read back from each
# contract's creation transaction, so the script needs nothing but the config and a build of contracts/.
# Safe to run again: contracts that are already verified are skipped. Optional: QIE_RPC_URL.
set -euo pipefail

cd "$(dirname "$0")/.."
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE
for tool in forge cast jq curl; do command -v "$tool" >/dev/null || { echo "$tool is required" >&2; exit 1; }; done

rpc=${QIE_RPC_URL:-$(jq -r '.rpc[0]' config/mainnet.json)}
explorer=$(jq -r .explorer.url config/mainnet.json)
api=$(jq -r .explorer.api config/mainnet.json)
solc=$(sed -nE 's/^solc_version = "([^"]+)"/\1/p' contracts/foundry.toml)
(cd contracts && forge build -q)

# config key -> source file:contract
targets=(
  ".kawal.lens KawalLens"
  ".kawal.attest KawalAttest"
  ".kawal.router KawalRouter"
  ".kawal.plans KawalPlans"
  ".kawal.fixtures.tax KawalFixtureToken"
  ".kawal.fixtures.trap KawalFixtureToken"
)
info() { curl -fsS -m 30 "$explorer/api/v2/addresses/$1"; }
failed=0
for t in "${targets[@]}"; do
  read -r key name <<<"$t"
  address=$(jq -r "$key" config/mainnet.json)
  [ "$address" != "null" ] || { echo "$key: no address in config" >&2; exit 1; }
  if [ "$(info "$address" | jq -r .is_verified)" = "true" ]; then
    echo "$name $address: already verified"
    continue
  fi
  creation=$(info "$address" | jq -r .creation_transaction_hash)
  input=$(cast tx --rpc-url "$rpc" "$creation" input)
  code=$(jq -r .bytecode.object "contracts/out/$name.sol/$name.json")
  case "$input" in "$code"*) ;; *) echo "$name $address: creation code differs from this build" >&2; exit 1 ;; esac
  args=0x${input:${#code}}
  (cd contracts && forge verify-contract "$address" "src/$name.sol:$name" --verifier blockscout \
    --verifier-url "$api/" --compiler-version "$solc" --constructor-args "$args" --watch) 2>&1 | tail -3
  for _ in 1 2 3 4 5 6; do
    [ "$(info "$address" | jq -r .is_verified)" = "true" ] && break
    sleep 10
  done
  if [ "$(info "$address" | jq -r .is_verified)" = "true" ]; then
    echo "$name $address: verified"
  else
    echo "$name $address: NOT verified" >&2
    failed=1
  fi
done
[ "$failed" = 0 ] && echo "verify-contracts: PASS" || { echo "verify-contracts: FAIL" >&2; exit 1; }
