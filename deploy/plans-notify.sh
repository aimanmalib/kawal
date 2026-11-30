#!/usr/bin/env bash
# Plan payments notice (cron KAWAL-PLANS, decision 0068): reads the Subscribed events of KawalPlans since the last
# block it saw and sends one notice per payment through NOTIFY_CMD (the host's notifier), so the owner hears of every
# plan bought without watching the treasury. Reads only; it sends no transaction.
#
#   deploy/plans-notify.sh             read new events and notify
#   deploy/plans-notify.sh --dry-run   read and print, notify nothing, keep the saved block
#
# Host values come from deploy/hos.env (not tracked): KAWAL_TOOLS_PATH, NOTIFY_CMD, KAWAL_ATTEST_HOME (its folder keeps
# plans-notify.block, the last block read). The first run starts at the contract's deployment block.
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT" || exit 1
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE
env_file=${PLANS_ENV:-$ROOT/deploy/hos.env}
# shellcheck disable=SC1090
[ -r "$env_file" ] && . "$env_file"
[ -n "${KAWAL_TOOLS_PATH:-}" ] && PATH="$KAWAL_TOOLS_PATH:$PATH"
export PATH
for tool in cast jq; do command -v "$tool" >/dev/null || { echo "$tool is required" >&2; exit 1; }; done

dry=0
[ "${1:-}" = "--dry-run" ] && dry=1
contract=$(jq -r '.kawal.plans // empty' config/mainnet.json)
[ -n "$contract" ] || { echo "config/mainnet.json names no KawalPlans: nothing to watch"; exit 0; }
rpc=${QIE_RPC_URL:-$(jq -r '.rpc[0]' config/mainnet.json)}
decimals=$(jq -r '.tokens.qusdc.decimals' config/mainnet.json)
explorer=$(jq -r '.explorer.url' config/mainnet.json)
state=${KAWAL_ATTEST_HOME:?KAWAL_ATTEST_HOME is required}/plans-notify.block
deployed_block=$(jq -r '.kawal.plansBlock // 0' config/mainnet.json)

head=$(cast block-number --rpc-url "$rpc") || { echo "RPC unreachable" >&2; exit 1; }
from=$(( $(cat "$state" 2>/dev/null || echo "$deployed_block") + 1 ))
[ "$from" -le "$head" ] || { echo "no new blocks"; exit 0; }
# One window at a time keeps eth_getLogs inside the RPC's range limit.
window=5000
to=$(( from + window - 1 )); [ "$to" -gt "$head" ] && to=$head
plans=$(jq -r '[.plans[].id] | join(" ")' config/pricing.json)

logs=$(cast logs --rpc-url "$rpc" --from-block "$from" --to-block "$to" --address "$contract" \
  'Subscribed(address indexed account, address indexed payer, uint256 indexed planId, uint256 periods, uint256 amount, uint256 paidUntil)' --json) \
  || { echo "eth_getLogs failed for $from..$to" >&2; exit 1; }

count=$(printf '%s' "$logs" | jq 'length')
for i in $(seq 0 $(( count - 1 ))); do
  log=$(printf '%s' "$logs" | jq ".[$i]")
  account=0x$(printf '%s' "$log" | jq -r '.topics[1]' | tail -c 41)
  plan_id=$(( $(printf '%s' "$log" | jq -r '.topics[3]') ))
  data=$(printf '%s' "$log" | jq -r '.data' | sed 's/^0x//')
  periods=$(( 16#${data:0:64} ))
  amount=$(cast to-unit "0x${data:64:64}" "$decimals" 2>/dev/null || echo "?")
  until_ts=$(( 16#${data:128:64} ))
  tx=$(printf '%s' "$log" | jq -r '.transactionHash')
  plan=$(echo "$plans" | cut -d' ' -f$(( plan_id + 1 )))
  text="Kawal: bayaran pelan masuk — ${plan:-plan $plan_id}, $periods tempoh, $amount QUSDC dari $account, aktif hingga $(date -u -d "@$until_ts" +%F). $explorer/tx/$tx"
  if [ "$dry" = 1 ]; then echo "dry run: $text"; elif [ -n "${NOTIFY_CMD:-}" ]; then $NOTIFY_CMD "$text" info; else echo "$text"; fi
done
[ "$dry" = 1 ] || echo "$to" > "$state"
echo "plans-notify: $count payment(s) in blocks $from..$to"
