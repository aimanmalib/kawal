#!/usr/bin/env bash
# Reads forge broadcast files back from the chain, so refused transactions show as mined reverts.
#   broadcast_table <rpc-url> <run.json>...   Markdown table: call, transaction hash, status, gas used
#     CALL_NAMES (optional): JSON object of lower-case address -> name, used for calls to contracts deployed earlier
#   receipt_statuses <run.json> <rpc-url>     "1 0 ..." per transaction (x = no receipt)

_broadcast_calls() {
  jq -r --argjson names "${CALL_NAMES:-{\}}" '.transactions[] | [.hash, (if .transactionType == "CREATE"
    then "create " + .contractName
    else (.contractName // $names[.transaction.to | ascii_downcase] // .transaction.to) + "."
      + ((.function // "transfer") | sub("\\(.*"; "")) end)] | @tsv' "$@"
}

_receipt_status() {
  case "$(cast receipt --rpc-url "$2" "$1" status 2>/dev/null)" in
    1* | true*) echo 1 ;;
    0* | false*) echo 0 ;;
    *) echo x ;;
  esac
}

receipt_statuses() {
  local hash
  jq -r '.transactions[].hash' "$1" | while read -r hash; do _receipt_status "$hash" "$2"; done | paste -sd ' ' -
}

broadcast_table() {
  local rpc="$1" n=0 hash what status gas
  shift
  echo "| # | Call | Transaction | Status | Gas used |"
  echo "|---|---|---|---|---|"
  while IFS=$'\t' read -r hash what; do
    n=$((n + 1))
    case "$(_receipt_status "$hash" "$rpc")" in
      1) status="success" ;;
      0) status="reverted (recorded on chain)" ;;
      *) status="no receipt" ;;
    esac
    gas=$(cast receipt --rpc-url "$rpc" "$hash" gasUsed 2>/dev/null || echo "-")
    echo "| ${n} | ${what} | \`${hash}\` | ${status} | ${gas} |"
  done < <(_broadcast_calls "$@")
}
