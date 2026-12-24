#!/usr/bin/env bash
# Uptime watch for the public site (cron, every 5 minutes): GET / and /healthz through the public URL.
# Two failures in a row = one warning; recovery = one info line; each distinct text at most once per UTC day.
# Token previews are watched apart from the site: /healthz answers 200 even when no preview fork is ready, so
# pool.ready 0 in two checks in a row = one warning a day while it lasts; a ready fork again = one info line.
# A /healthz body without pool numbers is never judged.
# Host values come from deploy/hos.env (KAWAL_DOMAIN, NOTIFY_CMD). State: deploy/.uptime-state (not tracked).
# Every check appends "<epoch> <up|down>" to deploy/.uptime-log (not tracked); scripts/measure-uptime.ts reads it.
# Test overrides: UPTIME_URL, UPTIME_STATE, UPTIME_LOG, UPTIME_NOTIFY, UPTIME_NOW (epoch seconds), UPTIME_CONTAINER.
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
# shellcheck disable=SC1091
[ -r "$ROOT/deploy/hos.env" ] && . "$ROOT/deploy/hos.env"
URL=${UPTIME_URL:-https://${KAWAL_DOMAIN:-localhost}}
STATE=${UPTIME_STATE:-$ROOT/deploy/.uptime-state}
LOG=${UPTIME_LOG:-$ROOT/deploy/.uptime-log}
NOTIFY=${UPTIME_NOTIFY:-${NOTIFY_CMD:-}}
NOW=${UPTIME_NOW:-$(date +%s)}
CTR=${UPTIME_CONTAINER:-kawal-api}
DAY=$(date -u -d "@$NOW" +%F)

# State: line 1 = "<up|down> <failures>", then "pool <ok|dead> <checks without a ready fork>" and
# "sent <day> <hash of text>" lines. A state file without the pool line reads as "pool ok 0".
prev=up; fails=0
if [ -f "$STATE" ]; then read -r prev fails < <(head -1 "$STATE"); fi
[[ "${prev:-}" =~ ^(up|down)$ ]] || prev=up
[[ "${fails:-}" =~ ^[0-9]+$ ]] || fails=0
pool=ok; empty=0
read -r pool empty < <(sed -n 's/^pool //p' "$STATE" 2>/dev/null | head -1)
[[ "${pool:-}" =~ ^(ok|dead)$ ]] || pool=ok
[[ "${empty:-}" =~ ^[0-9]+$ ]] || empty=0
sent=$(grep "^sent $DAY " "$STATE" 2>/dev/null || true)

send() {  # $1 text, $2 level; once per text per UTC day
  local h; h=$(printf '%s' "$1" | md5sum | cut -c1-16)
  grep -q " $h\$" <<< "$sent" && return 0
  sent=$(printf '%s\nsent %s %s' "$sent" "$DAY" "$h")
  [ -n "$NOTIFY" ] && NOTIFY_KOD_KELUAR=1 "$NOTIFY" "$1" "$2" >/dev/null 2>&1
  return 0
}

bad=""
get() { curl -s -H 'x-kawal-internal: 1' -w '\n%{http_code}' -m 25 "$@" || true; }
c=$(get -o /dev/null "$URL/" | tail -n 1)
[ "${c:-000}" = 200 ] || bad="$bad /=${c:-000}"
health=$(get "$URL/healthz")
c=${health##*$'\n'}
forks=""  # "<ready> <size>", empty when /healthz did not say
if [ "${c:-000}" = 200 ]; then
  forks=$(jq -r '.pool | select(.size > 0) | "\(.ready) \(.size)"' <<< "${health%$'\n'*}" 2>/dev/null) || forks=""
  [[ "$forks" =~ ^[0-9]+\ [0-9]+$ ]] || forks=""
else
  bad="$bad /healthz=${c:-000}"
fi
if [ -z "$bad" ]; then echo "$NOW up" >> "$LOG"; else echo "$NOW down" >> "$LOG"; fi
ctr=$(docker inspect -f '{{.State.Status}}/{{.State.Health.Status}}' "$CTR" 2>/dev/null) || ctr=missing

if [ -z "$bad" ]; then
  [ "$prev" = down ] && send "Kawal ($URL) pulih: laman dan /healthz 200, kontena $ctr. Tiada tindakan perlu." info
  prev=up; fails=0
else
  fails=$((fails + 1))
  if [ "$fails" -ge 2 ] && [ "$prev" = up ]; then
    send "Kawal ($URL) tidak sihat dua semakan berturut:$bad; kontena $ctr. Semak deploy/deploy.sh --status; undur dengan --rollback." warn
    prev=down
  fi
fi

if [ -z "$forks" ]; then
  empty=0  # unknown: not a check without a fork, and not a recovery either
elif [ "${forks% *}" -gt 0 ]; then
  [ "$pool" = dead ] && send "Kawal ($URL): pratonton token pulih — ${forks/ //} fork sedia. Tiada tindakan perlu." info
  pool=ok; empty=0
else
  empty=$((empty + 1))
  if [ "$empty" -ge 2 ]; then
    send "Kawal ($URL): pratonton token mati — ${forks/ //} fork sedia dua semakan berturut (laman masih menjawab). Kenapa: fork anvil keluar dan belum pulih sendiri (RPC QIE tidak menjawab, atau anvil gagal bermula; sebab dalam docker logs $CTR). Buat: kalau kekal pada semakan seterusnya, docker restart $CTR." warn
    pool=dead
  fi
fi

{ echo "$prev $fails"; echo "pool $pool $empty"; grep . <<< "$sent" || true; } > "$STATE.tmp" && mv "$STATE.tmp" "$STATE"
exit 0
