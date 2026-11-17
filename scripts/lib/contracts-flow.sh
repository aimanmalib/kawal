#!/usr/bin/env bash
# Shared by scripts/contracts-dry-run.sh (local fork) and scripts/deploy-contracts.sh (mainnet): runs
# script/Deploy.s.sol and the four script/Evidence.s.sol scenarios against one RPC and keeps what the evidence
# files need. Sourced; the caller sets `rpc`, `work` (a folder it owns) and FOUNDRY_BROADCAST.
#   flow_deploy <deployer-key> <attester-address> <demo-address>   sets and exports KAWAL_<NAME>, sets deploy_log
#   flow_evidence <demo-key>                                        sets evidence_log and evidence_files
#   flow_call_names <attester-address> <demo-address> [<address> <name>]...   prints the CALL_NAMES JSON

. "$(dirname "${BASH_SOURCE[0]}")/broadcast-table.sh"

flow_run_script() {
  (cd contracts && forge script "$@" --rpc-url "$rpc" --broadcast -vv) >"$work/out.txt" 2>&1
}

flow_fail() {
  tail -40 "$work/out.txt" >&2
  echo "$(basename "$0" .sh): FAIL ($1)" >&2
  exit 1
}

flow_deploy() {
  KAWAL_DEPLOYER_KEY="$1" KAWAL_ATTESTER_ADDRESS="$2" KAWAL_DEMO_ADDRESS="$3" \
    flow_run_script script/Deploy.s.sol:Deploy --slow || flow_fail "Deploy.s.sol"
  deploy_log=$(grep -E '^\s*KAWAL_[A-Z]+=0x' "$work/out.txt" | sed 's/^ *//')
  eval "export $(echo "$deploy_log" | paste -sd ' ' -)"
}

# One run per scenario: forge stops at a reverted transaction, so the refused one is always last in its run.
# Forge exits non-zero for those runs; the outcome is checked against the expected receipt statuses instead.
flow_evidence() {
  local step got expected=("1" "0" "0" "1 1 0")
  evidence_log=""
  evidence_files=()
  for step in 1 2 3 4; do
    KAWAL_DEMO_KEY="$1" flow_run_script script/Evidence.s.sol:Evidence --sig 'run(uint8)' "$step" --skip-simulation || true
    grep -q '== Logs ==' "$work/out.txt" || flow_fail "Evidence.s.sol scenario $step did not run"
    cp "$FOUNDRY_BROADCAST/Evidence.s.sol/1990/run-latest.json" "$work/evidence-$step.json"
    evidence_files+=("$work/evidence-$step.json")
    got=$(receipt_statuses "$work/evidence-$step.json" "$rpc")
    [ "$got" = "${expected[$((step - 1))]}" ] || flow_fail "scenario $step statuses '$got', expected '${expected[$((step - 1))]}'"
    evidence_log+=$(sed -n '/== Logs ==/,/^$/p' "$work/out.txt" | sed '1d;/^$/d;s/^ *//')$'\n'
  done
}

flow_call_names() {
  local attester="$1" demo="$2"
  shift 2
  { echo "$deploy_log" | sed -E -e 's/^KAWAL_([A-Z]+)=(0x[0-9a-fA-F]+)$/\2 \1/' \
      -e 's/ (LENS|ATTEST|ROUTER)$/ Kawal\L\u\1/' -e 's/ (TAX|TRAP)$/ K\1 fixture/'
    echo "$(jq -r .qiedex.router config/mainnet.json) QIEDEX router"
    echo "$attester attester wallet"
    echo "$demo demo wallet"
    while [ $# -ge 2 ]; do echo "$1 $2"; shift 2; done; } |
    jq -Rn '[inputs | capture("^(?<a>0x[0-9a-fA-F]+) (?<n>.+)$") | {key: (.a | ascii_downcase), value: .n}] | from_entries'
}
