#!/usr/bin/env bash
# Uptime watch for the public site (cron, every 5 minutes): GET / and /healthz through the public URL.
# Two failures in a row = one warning; recovery = one info line; each distinct text at most once per UTC day.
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

# State: line 1 = "<up|down> <failures>", then "sent <day> <hash of text>" lines.
prev=up; fails=0
if [ -f "$STATE" ]; then read -r prev fails < <(head -1 "$STATE"); fi
[[ "${prev:-}" =~ ^(up|down)$ ]] || prev=up
[[ "${fails:-}" =~ ^[0-9]+$ ]] || fails=0
sent=$(grep "^sent $DAY " "$STATE" 2>/dev/null || true)

send() {  # $1 text, $2 level; once per text per UTC day
  local h; h=$(printf '%s' "$1" | md5sum | cut -c1-16)
  grep -q " $h\$" <<< "$sent" && return 0
  sent=$(printf '%s\nsent %s %s' "$sent" "$DAY" "$h")
  [ -n "$NOTIFY" ] && NOTIFY_KOD_KELUAR=1 "$NOTIFY" "$1" "$2" >/dev/null 2>&1
  return 0
}

bad=""
for p in / /healthz; do
  c=$(curl -s -H 'x-kawal-internal: 1' -o /dev/null -w '%{http_code}' -m 25 "$URL$p" || true)
  [ "${c:-000}" = 200 ] || bad="$bad $p=${c:-000}"
done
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

{ echo "$prev $fails"; grep . <<< "$sent" || true; } > "$STATE.tmp" && mv "$STATE.tmp" "$STATE"
exit 0
