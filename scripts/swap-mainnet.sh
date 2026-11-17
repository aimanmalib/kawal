#!/usr/bin/env bash
# Measures guarded swaps on QIE mainnet from the demo wallet, the way the app makes them: ask the live site for a
# quote (POST /v1/swap/quote), send the call it returns, then read what arrived from the router's GuardedSwap
# event. Writes evidence/swaps.md; scripts/measure-swaps.ts turns it into a section of docs/MEASURED.md.
#
#   KAWAL_KEYS_DIR=<folder with the demo key file> KAWAL_WORK_DIR=<persistent folder> \
#     scripts/swap-mainnet.sh --mainnet [site]
#
# Settings (count, amount, token, trial sale share, pacing) come from `swaps` in config/measure.json. The first
# `count` swaps are sent exactly as quoted; the next `trialSaleCount` are the same buy with the trial sale on
# (contracts/script/Swap.s.sol), to measure its gas; the last `previewGasCount` are sent as quoted again after quotes
# began to ask for the preview's gas plus a margin instead of a fixed limit, to measure what the wallet is billed then. Every swap is its own forge run kept in KAWAL_WORK_DIR, so a
# run that stops half way resumes without sending a swap twice. Optional: QIE_RPC_URL.
set -euo pipefail
set +x

cd "$(dirname "$0")/.."
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE
for tool in forge cast jq curl; do command -v "$tool" >/dev/null || { echo "$tool is required" >&2; exit 1; }; done
[ "${1:-}" = "--mainnet" ] || { echo "usage: $0 --mainnet [site] (sends real transactions)" >&2; exit 2; }
keys=${KAWAL_KEYS_DIR:?KAWAL_KEYS_DIR is required}
work=${KAWAL_WORK_DIR:?KAWAL_WORK_DIR is required}
mkdir -p "$work"
chmod 700 "$work"

cfg() { jq -r "$1" config/measure.json; }
site=${2:-$(cfg .site)}
site=${site%/}
header="$(jq -r .stats.internalHeader config/limits.json): 1"
rpc=${QIE_RPC_URL:-$(jq -r '.rpc[0]' config/mainnet.json)}
chain=$(jq -r .chainId config/mainnet.json)
router=$(jq -r .kawal.router config/mainnet.json)
token_id=$(cfg .swaps.token)
token=$(jq -r --arg t "$token_id" '.tokens[$t].address' config/mainnet.json)
symbol=$(jq -r --arg t "$token_id" '.tokens[$t].symbol' config/mainnet.json)
amount=$(cfg .swaps.amountWei)
count=$(cfg .swaps.count)
trials=$(cfg .swaps.trialSaleCount)
trial_bps=$(cfg .swaps.trialSaleBps)
pace=$(cfg .swaps.paceSeconds)
preview_gas=$(cfg '.swaps.previewGasCount // 0')
[ "$router" != null ] || { echo "kawal.router is not set in config/mainnet.json" >&2; exit 1; }
[ "$token" != null ] || { echo "token $token_id is not in config/mainnet.json" >&2; exit 1; }
[ "$(cast chain-id --rpc-url "$rpc")" = "$chain" ] || { echo "RPC is not chain $chain" >&2; exit 1; }
export FOUNDRY_BROADCAST="$work/broadcast"
# GuardedSwap(user, tokenIn, tokenOut, to, amountIn, delivered, buyTaxBps, sellTaxBps, oracleDevBps, probeBps)
topic=$(cast keccak 'GuardedSwap(address,address,address,address,uint256,uint256,uint16,uint16,uint16,uint16)')

fail() { [ -f "$work/out.txt" ] && tail -40 "$work/out.txt" >&2; echo "swap-mainnet: FAIL ($1)" >&2; exit 1; }
forge_swap() {
  (cd contracts && KAWAL_DEMO_KEY=$(tr -d '[:space:]' <"$keys/demo") forge script script/Swap.s.sol:Swap "$@" \
    --rpc-url "$rpc" -vv) >"$work/out.txt" 2>&1
}

(cd contracts && forge build >/dev/null) || fail "forge build"
forge_swap --sig 'demo()' || fail "demo address"
demo=$(awk '$1 == "demo" {print $2}' "$work/out.txt")
[ -n "$demo" ] || fail "demo address"
total=$((count + trials + preview_gas))
todo=0
for i in $(seq 1 "$total"); do [ -s "$work/swap-$i.json" ] || todo=$((todo + 1)); done
need=$((todo * amount))
[ "$(cast balance --rpc-url "$rpc" "$demo")" -gt "$need" ] || fail "demo wallet holds less than $need wei"

for i in $(seq 1 "$total"); do
  done_file="$work/swap-$i.json"
  [ -s "$done_file" ] && continue
  # A marker without a finished run means a send may have gone out: check the wallet by hand before resuming.
  [ -e "$work/sending-$i" ] && fail "swap $i was started but not recorded; check the demo wallet on the explorer, then remove $work/sending-$i"
  probe=0
  [ "$i" -gt "$count" ] && [ "$i" -le $((count + trials)) ] && probe=$trial_bps
  body=$(jq -nc --arg from "$demo" --arg t "$token" --arg a "$amount" '{from: $from, tokenOut: $t, amountIn: $a}')
  curl -fsS --max-time 90 -H "$header" -H 'content-type: application/json' -X POST "$site/v1/swap/quote" \
    -d "$body" >"$work/quote-$i.json" || fail "quote $i"
  [ "$(jq -r '.refusal == null and .tx.to != null' "$work/quote-$i.json")" = true ] || fail "quote $i refused: $(jq -c .refusal "$work/quote-$i.json")"
  read -r data value gas < <(jq -r '[.tx.data, .tx.value, .tx.gas] | @tsv' "$work/quote-$i.json")
  : >"$work/sending-$i"
  forge_swap --sig 'run(address,bytes,uint256,uint256,uint16)' "$router" "$data" "$(cast to-dec "$value")" \
    "$(cast to-dec "$gas")" "$probe" --broadcast --skip-simulation || fail "Swap.s.sol for swap $i"
  hash=$(jq -r '.transactions[0].hash' "$FOUNDRY_BROADCAST/Swap.s.sol/$chain/run-latest.json")
  receipt=$(cast receipt --json --rpc-url "$rpc" "$hash") || fail "no receipt for swap $i"
  word=$(jq -r --arg r "$router" --arg t "$topic" \
    '[.logs[] | select((.address | ascii_downcase) == ($r | ascii_downcase) and .topics[0] == $t) | .data][0] // ""' <<<"$receipt")
  delivered=-
  [ -n "$word" ] && delivered=$(cast to-dec "0x${word:130:64}")
  jq -n --argjson q "$(cat "$work/quote-$i.json")" --argjson r "$receipt" --arg probe "$probe" --arg delivered "$delivered" \
    --arg hash "$hash" '{
      quoteBlock: $q.block, previewDelivered: $q.measured.delivered, previewGas: ($q.preview.gasUsed // "-"),
      minOut: (if ($probe | tonumber) > 0 then (($q.guard.minOut | tonumber) * (10000 - ($probe | tonumber)) / 10000 | floor | tostring)
        else $q.guard.minOut end), probeBps: ($probe | tonumber), hash: $hash,
      block: ($r.blockNumber | tostring), status: ($r.status | tostring), delivered: $delivered, gasUsed: ($r.gasUsed | tostring)
    }' >"$done_file.tmp"
  mv "$done_file.tmp" "$done_file"
  rm -f "$work/sending-$i"
  echo "swap $i/$total: status $(jq -r .status "$done_file"), delivered $delivered"
  if [ "$i" -lt "$total" ]; then sleep "$pace"; fi
done

dec() { case "$1" in 0x*) cast to-dec "$1" ;; *) echo "$1" ;; esac; }
# QIE bills about half the gas limit for a call that uses less, so gasUsed is often that floor; the trace has what ran.
exec_gas() {
  local req
  req=$(jq -nc --arg h "$1" '{jsonrpc: "2.0", id: 1, method: "debug_traceTransaction", params: [$h, {tracer: "callTracer"}]}')
  dec "$(curl -fsS --max-time 60 -H 'content-type: application/json' -d "$req" "$rpc" | jq -r '.result.gasUsed // "-"')"
}
{
  echo "# Guarded swaps on QIE mainnet"
  echo
  echo "Generated by \`scripts/swap-mainnet.sh\`. Do not edit by hand."
  echo "Every transaction below was sent by the project's demo wallet and is internal: none of it is user activity."
  echo
  echo "- Date (UTC): $(date -u '+%Y-%m-%d %H:%M')"
  echo "- Chain: QIE Mainnet (chainId ${chain}); KawalRouter \`${router}\`; demo wallet \`${demo}\`"
  echo "- Each swap: \`POST /v1/swap/quote\` on \`${site#https://}\` for ${amount} wei of QIE to ${symbol} (\`${token}\`), then the returned call, signed and sent"
  echo "- Swaps sent exactly as quoted: ${count}; the same buy with a trial sale of ${trial_bps} bps: ${trials}; sent as quoted after quotes began to ask for the preview's gas plus a margin (gas from preview): ${preview_gas}"
  echo "- Preview: what the quote's own run of the call delivered on a fork at the quote block. Delivered: the \`GuardedSwap\` event."
  echo "  The trial sale sells part of the amount bought back to the pool, so those rows deliver less than their preview by design."
  echo "- Gas used: from the receipt, what the wallet paid for. On QIE a call that uses less than about half of its gas limit is billed about half of the limit."
  echo "  Execution gas: what the call ran, from \`debug_traceTransaction\` (call tracer). Gas limit: what the quote asked the wallet to sign with."
  echo
  echo "| # | Kind | Quote block | Preview delivered | Preview gas | Min out | Transaction | Block | Status | Delivered | Gas used | Execution gas | Gas limit |"
  echo "|---|---|---|---|---|---|---|---|---|---|---|---|---|"
  for i in $(seq 1 "$total"); do
    f="$work/swap-$i.json"
    kind="as quoted"
    [ "$(jq -r .probeBps "$f")" = 0 ] || kind="trial sale"
    [ "$i" -le $((count + trials)) ] || kind="gas from preview"
    status=$(dec "$(jq -r .status "$f")")
    case "$status" in 1) status=success ;; 0) status="reverted (recorded on chain)" ;; esac
    echo "| $i | $kind | $(jq -r .quoteBlock "$f") | $(jq -r .previewDelivered "$f") | $(dec "$(jq -r .previewGas "$f")") | $(jq -r .minOut "$f") | \`$(jq -r .hash "$f")\` | $(dec "$(jq -r .block "$f")") | $status | $(jq -r .delivered "$f") | $(dec "$(jq -r .gasUsed "$f")") | $(exec_gas "$(jq -r .hash "$f")") | $(dec "$(jq -r '.tx.gas // "-"' "$work/quote-$i.json")") |"
  done
} >evidence/swaps.md

echo "swap-mainnet: PASS, ${total} swaps -> evidence/swaps.md"
