#!/usr/bin/env bash
# Deploys Kawal on QIE mainnet with the project wallets: script/Deploy.s.sol, the four script/Evidence.s.sol
# scenarios (two of them are refused on purpose and mined as reverts), and an optional one-off transfer to the
# team's submission wallet. Then writes the addresses into config/mainnet.json ("kawal") and evidence/mainnet.md.
#
#   KAWAL_KEYS_DIR=<folder with deployer, attester, demo key files> KAWAL_WORK_DIR=<persistent folder> \
#     [KAWAL_TEAM_WALLET=0x… KAWAL_TEAM_QIE=2] scripts/deploy-contracts.sh --mainnet
#
# Keys are read from files at run time and handed to forge/cast through the environment; they are never printed.
# Every finished step leaves a file in KAWAL_WORK_DIR, so a run that stops half way resumes where it stopped and
# never deploys twice. Rehearse first with scripts/contracts-dry-run.sh. Optional: QIE_RPC_URL.
set -euo pipefail
set +x

cd "$(dirname "$0")/.."
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE
. scripts/lib/contracts-flow.sh
for tool in forge cast jq; do command -v "$tool" >/dev/null || { echo "$tool is required" >&2; exit 1; }; done
[ "${1:-}" = "--mainnet" ] || { echo "usage: $0 --mainnet (sends real transactions)" >&2; exit 2; }
keys=${KAWAL_KEYS_DIR:?KAWAL_KEYS_DIR is required}
work=${KAWAL_WORK_DIR:?KAWAL_WORK_DIR is required}
mkdir -p "$work"
chmod 700 "$work"

rpc=${QIE_RPC_URL:-$(jq -r '.rpc[0]' config/mainnet.json)}
chain=$(jq -r .chainId config/mainnet.json)
[ "$(cast chain-id --rpc-url "$rpc")" = "$chain" ] || { echo "RPC is not chain $chain" >&2; exit 1; }

key() { tr -d '[:space:]' <"$keys/$1"; }
# Addresses come from the config (deployer, attester, demo); forge derives the senders from the keys itself, and
# Deploy.s.sol refuses to start when the deployer key does not hold the plan's QIE.
wallet() { jq -r ".kawal.internalWallets[$1]" config/mainnet.json; }
deployer=$(wallet 0)
attester=$(wallet 1)
demo=$(wallet 2)
# One line per wallet: "<role> <address> <balance in QIE>", read at block "$1".
balances() {
  local role a
  for role in deployer attester demo; do
    a=${!role}
    echo "$role $a $(cast balance --rpc-url "$rpc" --block "$1" --ether "$a")"
  done
}
[ -s "$work/balances-before.txt" ] || {
  b=$(cast block-number --rpc-url "$rpc")
  echo "$b" >"$work/block-before.txt"
  balances "$b" >"$work/balances-before.txt"
}

export FOUNDRY_BROADCAST="$work/broadcast"
if [ -s "$work/deploy.env" ]; then
  deploy_log=$(cat "$work/deploy.env")
  eval "export $(echo "$deploy_log" | paste -sd ' ' -)"
else
  [ "$(jq -r .kawal.router config/mainnet.json)" = "null" ] || { echo "config already has a router; refusing to deploy again" >&2; exit 1; }
  flow_deploy "$(key deployer)" "$attester" "$demo"
  echo "$deploy_log" >"$work/deploy.env"
fi

if [ -s "$work/evidence.log" ]; then
  evidence_log=$(cat "$work/evidence.log")$'\n'
  evidence_files=("$work"/evidence-[1-4].json)
else
  flow_evidence "$(key demo)"
  printf '%s' "$evidence_log" >"$work/evidence.log"
fi

team_args=()
if [ -n "${KAWAL_TEAM_WALLET:-}" ]; then
  if [ ! -s "$work/team-transfer.json" ]; then
    KAWAL_DEPLOYER_KEY=$(key deployer) flow_run_script script/Transfer.s.sol:Transfer \
      --sig 'run(address,uint256)' "$KAWAL_TEAM_WALLET" "$(cast to-wei "${KAWAL_TEAM_QIE:-2}")" || flow_fail "Transfer.s.sol"
    cp "$FOUNDRY_BROADCAST/Transfer.s.sol/1990/run-latest.json" "$work/team-transfer.json"
    [ "$(receipt_statuses "$work/team-transfer.json" "$rpc")" = "1" ] || flow_fail "team transfer not mined"
  fi
  team_args=("$KAWAL_TEAM_WALLET" "team submission wallet")
fi
b=$(cast block-number --rpc-url "$rpc")
echo "$b" >"$work/block-after.txt"
balances "$b" >"$work/balances-after.txt"

CALL_NAMES=$(flow_call_names "$attester" "$demo" "${team_args[@]}")
export CALL_NAMES

hash_of() { jq -r ".transactions[$2].hash" "$1"; }
router_block=$(cast receipt --rpc-url "$rpc" \
  "$(jq -r '.transactions[] | select(.contractName == "KawalRouter") | .hash' "$FOUNDRY_BROADCAST/Deploy.s.sol/1990/run-latest.json")" blockNumber)
tmp=$(mktemp)
jq --arg lens "$KAWAL_LENS" --arg attest "$KAWAL_ATTEST" --arg router "$KAWAL_ROUTER" --arg tax "$KAWAL_TAX" \
  --arg trap "$KAWAL_TRAP" --argjson block "$router_block" \
  --arg guarded "$(hash_of "$work/evidence-1.json" 0)" --arg rejected "$(hash_of "$work/evidence-3.json" 0)" \
  '.kawal.router = $router | .kawal.attest = $attest | .kawal.lens = $lens | .kawal.fixtures = {tax: $tax, trap: $trap}
   | .kawal.routerBlock = $block | .kawal.evidence = {guarded: $guarded, rejected: $rejected}' \
  config/mainnet.json >"$tmp"
# Keep the file's own layout: rewrite only the "kawal" block in place.
python3 -I - config/mainnet.json "$tmp" <<'PY'
import json, re, sys
path, new = sys.argv[1], json.load(open(sys.argv[2]))["kawal"]
whole = open(path).read()
start = whole.index('\n  "kawal": {')
head, text = whole[:start], whole[start:]
k = new
fixtures = '{ "tax": %s, "trap": %s }' % (json.dumps(k["fixtures"]["tax"]), json.dumps(k["fixtures"]["trap"]))
evidence = '{ "guarded": %s, "rejected": %s }' % (json.dumps(k["evidence"]["guarded"]), json.dumps(k["evidence"]["rejected"]))
for name, value in (("router", json.dumps(k["router"])), ("attest", json.dumps(k["attest"])), ("lens", json.dumps(k["lens"])),
                    ("fixtures", fixtures), ("routerBlock", str(k["routerBlock"])), ("evidence", evidence)):
    text, n = re.subn(r'(\n    "%s": )(null|"[^"]*"|\d+|\{[^{}]*\})' % name, lambda m: m.group(1) + value, text, count=1)
    assert n == 1, name
json.loads(head + text)
open(path, "w").write(head + text)
PY
rm -f "$tmp"

table() {
  echo "| Wallet | Address | Balance |"
  echo "|---|---|---|"
  awk '{ printf "| %s | `%s` | %s |\n", $1, $2, $3 }' "$1"
}
team_files=()
[ -s "$work/team-transfer.json" ] && team_files=("$work/team-transfer.json")
{
  echo "# Kawal on QIE mainnet"
  echo
  echo "Generated by \`scripts/deploy-contracts.sh\`. Do not edit by hand."
  echo "Every transaction below was sent by the project's own wallets and is internal: none of it is user activity."
  echo
  echo "- Date (UTC): $(date -u '+%Y-%m-%d %H:%M')"
  echo "- Chain: QIE Mainnet (chainId ${chain}); explorer $(jq -r .explorer.url config/mainnet.json)"
  echo "- Tool: $(forge --version | head -1)"
  echo "- Wallets: deployer \`${deployer}\`, attester \`${attester}\`, demo \`${demo}\`"
  echo
  echo "## Contracts"
  echo
  echo "| Contract | Address |"
  echo "|---|---|"
  echo "$deploy_log" | sed -E -e 's/^KAWAL_(LENS|ATTEST|ROUTER)=(0x[0-9a-fA-F]+)$/| Kawal\L\u\1\E | `\2` |/' \
    -e 's/^KAWAL_(TAX|TRAP)=(0x[0-9a-fA-F]+)$/| K\1 fixture (test token) | `\2` |/'
  echo
  echo "KawalRouter was created in block ${router_block}."
  echo
  echo "## Deploy.s.sol"
  echo
  broadcast_table "$rpc" "$FOUNDRY_BROADCAST/Deploy.s.sol/1990/run-latest.json"
  echo
  echo "## Evidence.s.sol"
  echo
  echo "Scenario 1 is a guarded buy that goes through; scenarios 2 and 3 are refused by KawalRouter; scenario 4 buys"
  echo "the trap fixture without the trial sell, and the plain sell that follows fails. Refused calls are sent with a"
  echo "fixed gas limit so they are mined. On QIE their receipts report half of that limit as gas used, more than the"
  echo 'call itself spent (see its trace); the revert data on chain is the expected error (`cast run <hash>`).'
  echo
  echo '```text'
  echo -n "$evidence_log"
  echo '```'
  echo
  broadcast_table "$rpc" "${evidence_files[@]}" "${team_files[@]}"
  echo
  echo "## Balances (QIE)"
  echo
  echo "Before the first transaction (block $(cat "$work/block-before.txt")):"
  echo
  table "$work/balances-before.txt"
  echo
  echo "After the last one (block $(cat "$work/block-after.txt")):"
  echo
  table "$work/balances-after.txt"
} >evidence/mainnet.md

echo "deploy-contracts: PASS, router ${KAWAL_ROUTER} (block ${router_block}) -> config/mainnet.json, evidence/mainnet.md"
