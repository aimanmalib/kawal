#!/usr/bin/env bash
# Daily on-chain attestation (cron KAWAL-ATTEST): publishes the token board's verdicts to KawalAttest from the
# attester wallet with scripts/attest-tokens.sh, in a new work folder per UTC day. A day that finished is not
# run again; a day that stopped half way resumes in the same folder (no batch is sent twice).
#
#   deploy/attest-daily.sh             run (sends real transactions on QIE mainnet)
#   deploy/attest-daily.sh --dry-run   every check (tools, key file, stop switch, balance, site), nothing sent
#
# Stops before sending:
#   - while the stop-switch file PERANAN_HENTI exists (exit 5; the refusal is logged with PERANAN_KELUAR_PY tolak);
#   - when the attester balance is below config/limits.json attest.minBalanceQie (exit 4; one funding reminder a day).
# Host values come from deploy/hos.env (not tracked): KAWAL_KEYS_DIR, KAWAL_ATTEST_HOME, KAWAL_TOOLS_PATH,
# PERANAN_HENTI, PERANAN_KELUAR_PY, NOTIFY_CMD, ATTEST_LOW_MSG, ATTEST_FAIL_MSG ({balance} {min} {topup}
# {address} {reason} {hint} {log} are filled in). {hint} says what to do about the failure: ATTEST_HINT_<CODE> (for
# example ATTEST_HINT_POOL_UNAVAILABLE), else config/limits.json attest.failHints for that code, else the same two for
# _default (ATTEST_HINT__DEFAULT). Without PERANAN_HENTI the run refuses to start.
# Test overrides: ATTEST_ENV (instead of deploy/hos.env), ATTEST_SITE, ATTEST_DAY, ATTEST_BALANCE (QIE), ATTEST_RUN (command
# instead of scripts/attest-tokens.sh), ATTEST_NOTIFY (instead of NOTIFY_CMD).
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT" || exit 1
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE
env_file=${ATTEST_ENV:-$ROOT/deploy/hos.env}
# shellcheck disable=SC1090
[ -r "$env_file" ] && . "$env_file"
[ -n "${KAWAL_TOOLS_PATH:-}" ] && PATH="$KAWAL_TOOLS_PATH:$PATH"
export PATH

dry=0
[ "${1:-}" = "--dry-run" ] && dry=1
home=${KAWAL_ATTEST_HOME:?KAWAL_ATTEST_HOME is required}
day=${ATTEST_DAY:-$(date -u +%F)}
work="$home/$day"
log="$home/attest.log"
mkdir -p "$home" && chmod 700 "$home"
NOTIFY=${ATTEST_NOTIFY:-${NOTIFY_CMD:-}}
attester=$(jq -r .attesters.kawal config/mainnet.json)
min=$(jq -r .attest.minBalanceQie config/limits.json)
topup=$(jq -r .attest.topUpQie config/limits.json)

LOW_DEFAULT='⏰ Kawal: daily attestation stopped for lack of funds — attester balance {balance} QIE (< {min}); send {topup} QIE (QIE mainnet) to {address}.'
FAIL_DEFAULT='Kawal daily attestation failed: {reason}. What to do: {hint} Log: {log}.'

say() { printf '%s %s\n' "$(date -u '+%F %T')" "$*" | tee -a "$log"; }
fill() {  # $1 template; fills the {names} above
  local t=$1
  t=${t//\{balance\}/${balance:-?}}; t=${t//\{min\}/$min}; t=${t//\{topup\}/$topup}
  t=${t//\{address\}/$attester}; t=${t//\{reason\}/"${reason:-}"}; t=${t//\{hint\}/"${hint:-}"}
  t=${t//\{log\}/$log}
  printf '%s' "$t"
}
fail_code() {  # $1 reason; prints the error code it carries, _default when it has none
  local code
  code=$(sed -nE 's/.*\(HTTP [0-9]{3} ([a-z_]+)\).*/\1/p' <<<"$1")
  [[ "$1" == *'RPC is not chain '* ]] && code=chain_mismatch
  printf '%s' "${code:-_default}"
}
hint_for() {  # $1 code; prints what to do about it
  local name="ATTEST_HINT_${1^^}" text
  text=${!name:-}
  [ -n "$text" ] || text=$(jq -r --arg code "$1" '.attest.failHints[$code] // empty' config/limits.json)
  if [ -z "$text" ] && [ "$1" != _default ]; then text=$(hint_for _default); fi
  printf '%s' "$text"
}
notify_once() {  # $1 kind, $2 text, $3 level: at most one message of a kind per UTC day
  local mark="$home/notified-$1-$day"
  [ -e "$mark" ] && return 0
  [ "$dry" = 1 ] && { say "dry run: would notify ($3): $2"; return 0; }
  [ -n "$NOTIFY" ] || return 0
  NOTIFY_KOD_KELUAR=1 "$NOTIFY" "$2" "$3" >/dev/null 2>&1 && : >"$mark"
}
stopped() {
  [ -n "${PERANAN_KELUAR_PY:-}" ] && python3 "$PERANAN_KELUAR_PY" tolak kawal-attest >/dev/null 2>&1
  say "stopped by the stop switch: nothing sent"
  exit 5
}

exec 9>"$home/.lock"
flock -n 9 || { say "another attestation run is going on; skipped"; exit 0; }

[ -e "$work/done" ] && { say "$day already attested; nothing to do"; exit 0; }
for tool in forge cast jq curl python3; do command -v "$tool" >/dev/null || { say "FAIL: $tool not on PATH"; exit 1; }; done
[ -n "${PERANAN_HENTI:-}" ] || { say "FAIL: PERANAN_HENTI (stop-switch file) is not set; refusing to run"; exit 1; }
keys=${KAWAL_KEYS_DIR:?KAWAL_KEYS_DIR is required}
[ -r "$keys/attester" ] || { say "FAIL: no readable attester key file in KAWAL_KEYS_DIR"; exit 1; }
# Owner's stop switch (PERANAN_HENTI): while the file exists, no transaction is sent. The intent before each batch
# (NIAT_KELUAR, reconciled with the chain after a crash) is written by scripts/attest-tokens.sh.
[ -e "$PERANAN_HENTI" ] && stopped

rpc=${QIE_RPC_URL:-$(jq -r '.rpc[0]' config/mainnet.json)}
balance=${ATTEST_BALANCE:-$(cast balance --ether --rpc-url "$rpc" "$attester" 2>/dev/null)}
[[ "$balance" =~ ^[0-9]+(\.[0-9]+)?$ ]] || { say "FAIL: attester balance unreadable from $rpc"; exit 1; }
if python3 -c 'import sys; from decimal import Decimal as D; sys.exit(0 if D(sys.argv[1]) < D(sys.argv[2]) else 1)' "$balance" "$min"; then
  say "attester balance $balance QIE is below $min: stopped before sending"
  notify_once low "$(fill "${ATTEST_LOW_MSG:-$LOW_DEFAULT}")" warn
  exit 4
fi

site=${ATTEST_SITE:-$(jq -r .site config/measure.json)}
header="$(jq -r .stats.internalHeader config/limits.json): 1"
curl -fsS -m 30 -o /dev/null -H "$header" "${site%/}/v1/tokens" || { say "FAIL: ${site%/}/v1/tokens did not answer"; exit 1; }

if [ "$dry" = 1 ]; then
  say "dry run: balance $balance QIE (>= $min), stop switch clear, board answers; would run scripts/attest-tokens.sh --mainnet in $work"
  exit 0
fi

mkdir -p "$work" && chmod 700 "$work"
say "attesting in $work (attester balance $balance QIE)"
run_start=$(wc -c <"$log")
KAWAL_KEYS_DIR="$keys" QIE_RPC_URL="$rpc" KAWAL_WORK_DIR="$work" KAWAL_STOP_FILE="$PERANAN_HENTI" KAWAL_EVIDENCE_FILE="$work/attestations.md" \
  ${ATTEST_RUN:-bash scripts/attest-tokens.sh --mainnet} >>"$log" 2>&1
rc=$?
case $rc in
  0)
    : >"$work/done"
    say "attested: $(grep -o 'attest-tokens: PASS.*' "$log" | tail -1 | cut -c1-200)"
    [ -n "${PERANAN_KELUAR_PY:-}" ] && python3 "$PERANAN_KELUAR_PY" rekod kawal-attest --apa "daily token verdicts attested ($day)" \
      --di-mana "QIE mainnet KawalAttest" --bukti "$work/attestations.md" >/dev/null 2>&1
    exit 0
    ;;
  5) stopped ;;
  *)
    # Only what this run wrote: an older FAIL line would name the wrong cause.
    output=$(tail -c "+$((run_start + 1))" "$log")
    reason=$(grep -o 'attest-tokens: FAIL.*' <<<"$output" | tail -1 | cut -c1-160)
    [ -n "$reason" ] || reason=$(grep -v '^20[0-9][0-9]-' <<<"$output" | tail -1 | cut -c1-160)
    hint=$(hint_for "$(fail_code "$reason")")
    say "FAIL (exit $rc): ${reason:-see log}"
    notify_once fail "$(fill "${ATTEST_FAIL_MSG:-$FAIL_DEFAULT}")" warn
    exit "$rc"
    ;;
esac
