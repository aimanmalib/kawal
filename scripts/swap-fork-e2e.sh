#!/usr/bin/env bash
# End-to-end guarded swap on a local anvil fork of QIE mainnet: deploy the contracts with script/Deploy.s.sol,
# start the API pointed at that fork with the router address in its config, ask POST /v1/swap/quote for three
# buys and send each returned transaction exactly as a wallet would. Expected: QIE -> QUSDC delivered at or above
# the quoted floor; both fixtures refused (SellProbeFailed: neither lets the router sell back, so the trial sell
# fails), receipt status 0. Writes evidence/swap-fork.md. Nothing is sent to mainnet; wallets are throwaway.
# Needs network access to a QIE RPC. Optional: QIE_RPC_URL, SWAP_E2E_PORT (default 18700).
set -euo pipefail

cd "$(dirname "$0")/.."
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE
for tool in forge cast anvil jq curl node; do command -v "$tool" >/dev/null || { echo "$tool is required" >&2; exit 1; }; done

rpc_upstream=${QIE_RPC_URL:-$(jq -r '.rpc[0]' config/mainnet.json)}
port=${SWAP_E2E_PORT:-18700}
api_port=$((port + 1))
rpc="http://127.0.0.1:${port}"
api="http://127.0.0.1:${api_port}"
work=$(mktemp -d)
anvil_pid=""
api_pid=""
cleanup() {
  [ -n "$api_pid" ] && kill "$api_pid" 2>/dev/null && wait "$api_pid" 2>/dev/null
  [ -n "$anvil_pid" ] && kill "$anvil_pid" 2>/dev/null && wait "$anvil_pid" 2>/dev/null
  rm -rf "$work" contracts/cache/Deploy.s.sol
}
trap cleanup EXIT
fail() {
  echo "swap-fork-e2e: FAIL ($1)" >&2
  [ -f "$work/api.log" ] && tail -20 "$work/api.log" >&2
  exit 1
}

anvil --fork-url "$rpc_upstream" --hardfork shanghai --host 127.0.0.1 --port "$port" --silent &
anvil_pid=$!
for _ in $(seq 1 60); do cast chain-id --rpc-url "$rpc" >/dev/null 2>&1 && break; sleep 0.5; done
fork_block=$(cast block-number --rpc-url "$rpc")

for role in deployer attester demo; do cast wallet new --json >"$work/$role.json"; done
key() { jq -r '.data[0].private_key' "$work/$1.json"; }
addr() { jq -r '.data[0].address' "$work/$1.json"; }
cast rpc --rpc-url "$rpc" anvil_setBalance "$(addr deployer)" "$(cast to-hex "$(cast to-wei 30)")" >/dev/null
cast rpc --rpc-url "$rpc" anvil_setBalance "$(addr demo)" "$(cast to-hex "$(cast to-wei 5)")" >/dev/null

export FOUNDRY_BROADCAST="$work/broadcast"
(cd contracts && KAWAL_DEPLOYER_KEY=$(key deployer) KAWAL_ATTESTER_ADDRESS=$(addr attester) KAWAL_DEMO_ADDRESS=$(addr demo) \
  forge script script/Deploy.s.sol:Deploy --rpc-url "$rpc" --broadcast --slow -vv) >"$work/deploy.txt" 2>&1 || { tail -30 "$work/deploy.txt" >&2; fail "Deploy.s.sol"; }
eval "$(grep -E '^\s*KAWAL_[A-Z]+=0x' "$work/deploy.txt" | sed 's/^ */export /')"

# The API's own preview forks now fork the local fork, which has the router; one fork is enough here.
cp -r config "$work/config"
jq --arg rpc "$rpc" --arg r "$KAWAL_ROUTER" '.rpc = [$rpc] | .kawal.router = $r' config/mainnet.json >"$work/config/mainnet.json"
jq --argjson base $((port + 10)) '.pool.size = 1 | .pool.basePort = $base | .swap.quotePerMinutePerIp = 100' config/limits.json >"$work/config/limits.json"
(cd apps/api && KAWAL_CONFIG_DIR="$work/config" HOST=127.0.0.1 PORT="$api_port" exec node --import tsx src/server.ts) >"$work/api.log" 2>&1 &
api_pid=$!
for _ in $(seq 1 120); do
  curl -fsS "$api/healthz" 2>/dev/null | jq -e '.pool.ready >= 1' >/dev/null 2>&1 && break
  sleep 0.5
done
curl -fsS "$api/v1/swap/config" >"$work/config.json" || fail "GET /v1/swap/config"

rows=""
# quote <label> <token> <amount QIE> <expected receipt status> <expected refusal or ->
run_case() {
  local label=$1 token=$2 qie=$3 want_status=$4 want_refusal=$5 wei q refusal hash status delivered measured floor gas used
  wei=$(cast to-wei "$qie")
  q="$work/quote-$label.json"
  # A fork reset can time out on a slow public RPC (503); one retry, then fail.
  for attempt in 1 2; do
    curl -fsS -X POST "$api/v1/swap/quote" -H 'content-type: application/json' \
      -d "{\"from\":\"$(addr demo)\",\"tokenOut\":\"$token\",\"amountIn\":\"$wei\"}" >"$q" && break
    [ "$attempt" = 2 ] && fail "quote $label"
    sleep 5
  done
  refusal=$(jq -r '.refusal.error // "-"' "$q")
  [ "$refusal" = "$want_refusal" ] || fail "$label refusal '$refusal', expected '$want_refusal'"
  gas=$(cast to-dec "$(jq -r .tx.gas "$q")")
  hash=$(cast send --rpc-url "$rpc" --private-key "$(key demo)" --gas-limit "$gas" \
    --value "$(jq -r .tx.value "$q")" "$(jq -r .tx.to "$q")" "$(jq -r .tx.data "$q")" --json 2>/dev/null | jq -r .transactionHash) || true
  [ -n "$hash" ] && [ "$hash" != null ] || fail "$label send"
  cast receipt --rpc-url "$rpc" "$hash" --json >"$work/receipt.json" || fail "$label receipt"
  status=$(cast to-dec "$(jq -r .status "$work/receipt.json")")
  [ "$status" = "$want_status" ] || fail "$label receipt status $status, expected $want_status"
  used=$(cast to-dec "$(jq -r .gasUsed "$work/receipt.json")")
  # A swap the quote expects to go through must not run out of the gas the quote asked for.
  if [ "$status" = 1 ]; then [ "$gas" -lt "$(jq -r .preview.gasUsed "$q")" ] && fail "$label gas limit $gas under the preview's gas"; fi
  delivered="-"
  if [ "$status" = 1 ]; then
    local topic data
    topic=$(cast keccak 'GuardedSwap(address,address,address,address,uint256,uint256,uint16,uint16,uint16,uint16)')
    data=$(jq -r --arg t "$topic" '.logs[] | select(.topics[0] == $t) | .data' "$work/receipt.json")
    delivered=$(cast abi-decode --input 'f(address,uint256,uint256,uint16,uint16,uint16,uint16)' "$data" | sed -n 3p | awk '{print $1}')
    floor=$(jq -r .guard.minOut "$q")
    [ "$delivered" -ge "$floor" ] || fail "$label delivered $delivered under the quoted floor $floor"
  fi
  measured=$(jq -r '.measured.delivered // "-"' "$q")
  rows+="| $label | $qie | $(jq -r .block "$q") | $measured | $(jq -r .guard.minOut "$q") | $(jq -r '"\(.guard.maxTaxBps) / \(.guard.maxOracleDevBps) / \(.guard.probeBps)"' "$q") | $refusal | \`$hash\` | $status | $delivered | $gas | $used |"$'\n'
}

run_case "QIE to QUSDC" "$(jq -r .tokens.qusdc.address config/mainnet.json)" 1 1 -
run_case "QIE to KTAX fixture" "$KAWAL_TAX" 0.1 0 SellProbeFailed
run_case "QIE to KTRAP fixture" "$KAWAL_TRAP" 0.1 0 SellProbeFailed

{
  echo "# Guarded swap end to end (local fork of mainnet)"
  echo
  echo "Generated by \`scripts/swap-fork-e2e.sh\`. Do not edit by hand."
  echo
  echo "- Date (UTC): $(date -u '+%Y-%m-%d %H:%M')"
  echo "- Chain: QIE Mainnet (chainId $(jq -r .chainId config/mainnet.json)), forked locally at block ${fork_block}"
  echo "- Contracts: deployed to the fork by \`script/Deploy.s.sol\`; router \`${KAWAL_ROUTER}\` (fork address)"
  echo "- Flow: \`POST /v1/swap/quote\` from the API, then the returned transaction sent unchanged by a throwaway wallet"
  echo
  echo "Amounts are base units of the token bought. Limits = max tax bps / max oracle shortfall bps (10000 = off) / probe bps."
  echo "Gas limit = the limit the quote asked the wallet to sign with: the preview's gas plus \`swap.gasMarginBps\` of"
  echo "\`config/limits.json\`, or \`swap.gasLimit\` when the preview did not go through."
  echo
  echo "| Swap | QIE in | Quote block | Measured delivery | Floor (minOut) | Limits | Refusal in quote | Transaction (fork) | Status | Delivered | Gas limit | Gas used |"
  echo "|---|---|---|---|---|---|---|---|---|---|---|---|"
  echo -n "$rows"
} >evidence/swap-fork.md

echo "swap-fork-e2e: PASS, fork block ${fork_block} -> evidence/swap-fork.md"
