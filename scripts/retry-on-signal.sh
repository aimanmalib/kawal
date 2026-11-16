#!/usr/bin/env bash
# Run a command; if it was stopped from outside by SIGTERM or SIGKILL (busy shared host), run it once more.
# A real failure (any other non-zero exit) is never retried. pnpm reports a killed script as exit 1 plus
# "failed with signal SIGTERM", so the output is checked as well as the exit status.
set -uo pipefail

[ "$#" -gt 0 ] || { echo "usage: retry-on-signal.sh <command> [args...]" >&2; exit 2; }

out=$(mktemp)
trap 'rm -f "$out"' EXIT

attempt() {
  : >"$out"
  "$@" 2>&1 | tee "$out"
  return "${PIPESTATUS[0]}"
}

killed() {
  local rc=$1
  [ "$rc" -eq 143 ] || [ "$rc" -eq 137 ] || grep -Eq 'failed with signal SIG(TERM|KILL)' "$out"
}

attempt "$@"
rc=$?
if [ "$rc" -ne 0 ] && killed "$rc"; then
  echo "retry-on-signal: run was stopped by a signal (exit $rc), not by a failing check; running once more" >&2
  attempt "$@"
  rc=$?
fi
exit "$rc"
