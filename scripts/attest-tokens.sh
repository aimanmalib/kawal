#!/usr/bin/env bash
# Publishes the live token verdicts to KawalAttest on QIE mainnet from the attester wallet, then reads every
# attestation back from the chain and writes evidence/attestations.md.
#
#   KAWAL_KEYS_DIR=<folder with the attester key file> KAWAL_WORK_DIR=<persistent folder> \
#     scripts/attest-tokens.sh --mainnet [site]
#
# The tokens are those of GET /v1/tokens (the project's own test tokens left out) plus config/limits.json
# attest.alsoAttest (keys of config/mainnet.json tokens; the board leaves out WQIE and the stables). Each report comes from
# GET /v1/token/<address>; its reportHash is recomputed before anything is sent (scripts/lib/attest-plan.py).
# One attestBatch per report block. Reports and finished batches stay in KAWAL_WORK_DIR, so a run that stops
# half way resumes without sending a batch twice; a new folder attests newer reports. A token whose report is
# already the latest attestation on chain is left out (nothing new to say). A report that does not arrive is asked
# for again (config/limits.json attest.reportTries, reportRetrySeconds); the FAIL line then names the HTTP status and
# the API's error code.
# Optional: QIE_RPC_URL; KAWAL_EVIDENCE_FILE (default evidence/attestations.md); KAWAL_STOP_FILE: while that
# file exists nothing is sent and the run exits 5 (checked right before every batch); KAWAL_REPORT_RETRY_SECONDS
# (instead of attest.reportRetrySeconds).
set -euo pipefail
set +x

cd "$(dirname "$0")/.."
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE
. scripts/lib/broadcast-table.sh
for tool in forge cast jq curl python3; do command -v "$tool" >/dev/null || { echo "$tool is required" >&2; exit 1; }; done
[ "${1:-}" = "--mainnet" ] || { echo "usage: $0 --mainnet [site] (sends real transactions)" >&2; exit 2; }
keys=${KAWAL_KEYS_DIR:?KAWAL_KEYS_DIR is required}
work=${KAWAL_WORK_DIR:?KAWAL_WORK_DIR is required}
mkdir -p "$work/reports"
chmod 700 "$work"

site=${2:-$(jq -r .site config/measure.json)}
site=${site%/}
header="$(jq -r .stats.internalHeader config/limits.json): 1"
rpc=${QIE_RPC_URL:-$(jq -r '.rpc[0]' config/mainnet.json)}
chain=$(jq -r .chainId config/mainnet.json)
attest=$(jq -r .kawal.attest config/mainnet.json)
attester=$(jq -r .attesters.kawal config/mainnet.json)
[ "$attest" != null ] || { echo "kawal.attest is not set in config/mainnet.json" >&2; exit 1; }
[ "$(cast chain-id --rpc-url "$rpc")" = "$chain" ] || { echo "RPC is not chain $chain" >&2; exit 1; }
export FOUNDRY_BROADCAST="$work/broadcast"
evidence=${KAWAL_EVIDENCE_FILE:-evidence/attestations.md}
stop_file=${KAWAL_STOP_FILE:-}

fail() { [ -f "$work/out.txt" ] && tail -40 "$work/out.txt" >&2; echo "attest-tokens: FAIL ($1)" >&2; exit 1; }

# "verdict block hash" of the attester's latest attestation of a token, as KawalAttest holds it.
on_chain() {
  # cast prints "(2, 11970264, 1794916058 [1.794e9], 0x…)": drop the bracketed short forms, then split.
  cast call --rpc-url "$rpc" "$attest" 'latest(address,address)((uint8,uint64,uint64,bytes32))' "$attester" "$1" |
    sed -E 's/ \[[^]]*\]//g' | tr -d '()' | tr ',' ' ' | awk '{print $1, $2, $4}'
}

report_tries=$(jq -r '.attest.reportTries // 2' config/limits.json)
report_retry=${KAWAL_REPORT_RETRY_SECONDS:-$(jq -r '.attest.reportRetrySeconds // 0' config/limits.json)}

# Saves the report of token $1. On failure sets $answer to "HTTP <status> <code>": the code is the API's `error` field,
# or timeout / unreachable when no answer came (status 000).
fetch_report() {
  local tmp="$work/reports/$1.tmp" status rc=0 code
  status=$(curl -sS --max-time 90 -H "$header" -o "$tmp" -w '%{http_code}' "$site/v1/token/$1") || rc=$?
  if [ "$rc" = 0 ] && [ "$status" = 200 ] && [ -s "$tmp" ]; then
    mv "$tmp" "$work/reports/$1.json"
    return 0
  fi
  case $rc in
    0) code=$(jq -r '.error | strings | select(test("^[a-z_]{1,40}$"))' "$tmp" 2>/dev/null) || code='' ;;
    28) code=timeout ;;
    *) code=unreachable ;;
  esac
  rm -f "$tmp"
  answer="HTTP $status${code:+ $code}"
  return 1
}

# 1. Reports, saved once per work folder.
if [ ! -e "$work/plan.tsv" ]; then
  curl -fsS -H "$header" "$site/v1/tokens" | jq -r '.tokens[] | select(.fixture | not) | .token' >"$work/tokens.txt"
  [ -s "$work/tokens.txt" ] || fail "the token board is empty"
  # Plus the tokens named in config/limits.json attest.alsoAttest (the board leaves out WQIE and the stables).
  jq -r --slurpfile m config/mainnet.json '(.attest.alsoAttest // [])[] | $m[0].tokens[.].address // empty' config/limits.json |
    tr '[:upper:]' '[:lower:]' >>"$work/tokens.txt"
  sort -u -o "$work/tokens.txt" "$work/tokens.txt"
  while read -r token; do
    [ -s "$work/reports/$token.json" ] || [ -s "$work/unchanged/$token.json" ] && continue
    try=1
    until fetch_report "$token"; do
      [ "$try" -ge "$report_tries" ] && fail "no report for $token ($answer)"
      echo "attest-tokens: no report for $token ($answer), try $try of $report_tries; next in ${report_retry}s" >&2
      sleep "$report_retry"
      try=$((try + 1))
    done
  done <"$work/tokens.txt"
  # A report already attested (same block and hash, or an attestation from a later block) is set aside.
  mkdir -p "$work/unchanged"
  for f in "$work"/reports/*.json; do
    read -r _ at_block hash < <(on_chain "$(jq -r .token "$f")")
    if [ "$at_block" -ge "$(jq -r .block "$f")" ] 2>/dev/null; then mv "$f" "$work/unchanged/"; fi
  done
  python3 -I scripts/lib/attest-plan.py "$work/reports" >"$work/plan.tmp" || fail "report check"
  mv "$work/plan.tmp" "$work/plan.tsv"
fi

# 2. One batch per block.
(cd contracts && forge build >/dev/null) || fail "forge build"
batches=()
while IFS=$'\t' read -r block subjects verdicts hashes; do
  done_file="$work/attest-$block.json"
  intent="$work/attest-$block.intent"
  if [ ! -s "$done_file" ] && [ -e "$intent" ]; then
    # An earlier run decided to send this batch and stopped before it was recorded: its status is unknown.
    # Ask the chain instead of sending it again blindly.
    sent=1
    IFS=, read -ra subj <<<"${subjects//[\[\]]/}"
    IFS=, read -ra verd <<<"${verdicts//[\[\]]/}"
    IFS=, read -ra hsh <<<"${hashes//[\[\]]/}"
    for i in "${!subj[@]}"; do
      [ "$(on_chain "${subj[$i]}")" = "${verd[$i]} $block ${hsh[$i]}" ] || sent=0
    done
    [ "$sent" = 1 ] || fail "batch for block $block may have been sent by an earlier run; look up the attester's transactions on the explorer, then delete $intent to send it again"
    echo "attest-tokens: batch for block $block is already on chain (earlier run)" >&2
    continue
  fi
  if [ ! -s "$done_file" ]; then
    # Owner's stop switch, right before the transaction (deploy/attest-daily.sh passes the PERANAN_HENTI file).
    if [ -n "$stop_file" ] && [ -e "$stop_file" ]; then
      echo "attest-tokens: stopped by the stop switch ($stop_file); nothing more sent" >&2
      exit 5
    fi
    # NIAT_KELUAR: the intent is written before the transaction, so a crash in between is reconciled above.
    : >"$intent"
    (cd contracts && KAWAL_ATTESTER_KEY=$(tr -d '[:space:]' <"$keys/attester") forge script script/Attest.s.sol:Attest \
      --sig 'run(address,address[],uint8[],bytes32[],uint64)' "$attest" "$subjects" "$verdicts" "$hashes" "$block" \
      --rpc-url "$rpc" --broadcast --slow -vv) >"$work/out.txt" 2>&1 || fail "Attest.s.sol at block $block"
    cp "$FOUNDRY_BROADCAST/Attest.s.sol/$chain/run-latest.json" "$done_file"
  fi
  [ "$(receipt_statuses "$done_file" "$rpc")" = "1" ] || fail "batch for block $block not mined"
  batches+=("$done_file")
done <"$work/plan.tsv"

# 3. Read every attestation back and write the evidence.
rows=$(mktemp)
trap 'rm -f "$rows"' EXIT
for f in "$work"/reports/*.json; do
  [ -e "$f" ] || continue
  token=$(jq -r .token "$f")
  got=$(on_chain "$token")
  want=$(jq -r '"\(.verdict) \(.block) \(.reportHash)"' "$f")
  [ "$got" = "$want" ] || fail "chain holds '$got' for $token, expected '$want'"
  jq -r '"| `\(.token)` | \(.facts.symbol // "n/a" | tostring | gsub("\\|"; "\\\\|") | gsub("<"; "&lt;")) | \(.verdict) (\(.verdictLabel)) | \(.block) | `\(.reportHash)` |"' "$f" >>"$rows"
done

count=$(wc -l <"$rows")
unchanged=$(find "$work/unchanged" -name '*.json' 2>/dev/null | wc -l)
if [ "$count" = 0 ]; then
  echo "attest-tokens: PASS, nothing new to attest ($unchanged tokens unchanged since their last attestation)"
  exit 0
fi
mkdir -p "$(dirname "$evidence")"
CALL_NAMES=$(jq -n --arg a "$attest" '{($a | ascii_downcase): "KawalAttest"}')
export CALL_NAMES
{
  echo "# Token verdicts attested on QIE mainnet"
  echo
  echo "Generated by \`scripts/attest-tokens.sh\`. Do not edit by hand."
  echo "Every transaction below was sent by the project's attester wallet and is internal: none of it is user activity."
  echo
  echo "- Date (UTC): $(date -u '+%Y-%m-%d %H:%M')"
  echo "- KawalAttest: \`${attest}\`; attester \`${attester}\`"
  echo "- Reports: \`GET /v1/token/<address>\` on \`${site#https://}\` for every token on the board (test tokens left out) and the tokens in \`config/limits.json\` \`attest.alsoAttest\`"
  echo "- Tokens attested: ${count}, in ${#batches[@]} batch$([ "${#batches[@]}" = 1 ] || echo es) (one per report block)"
  echo "- Tokens left out because their report was already the latest attestation: ${unchanged}"
  echo
  echo "Each report hash was recomputed from the report before it was sent, and each attestation was read back with"
  echo "\`latest(attester, token)\` after the batches were mined: verdict, block and hash match the report."
  echo
  echo "| Token | Symbol | Verdict | Report block | Report hash |"
  echo "|---|---|---|---|---|"
  sort -t'|' -k5,5n "$rows"
  echo
  echo "## Transactions"
  echo
  broadcast_table "$rpc" "${batches[@]}"
} >"$evidence"

echo "attest-tokens: PASS, ${count} tokens in ${#batches[@]} batches -> $evidence"
