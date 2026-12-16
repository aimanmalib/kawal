#!/usr/bin/env bash
# Deploy Kawal as one container behind the host's reverse proxy.
#   deploy/deploy.sh             build HEAD from a clean `git archive`, run it, install the route, verify
#   deploy/deploy.sh --rollback  run the previous image again (held by the stopped `kawal-undur` container)
#   deploy/deploy.sh --status    container, tags, rollback image, public health and running commit
#
# Host values live in deploy/hos.env (not tracked): KAWAL_DOMAIN KAWAL_NETWORK KAWAL_TRUST_PROXY
# KAWAL_DATA_DIR PROXY_CONTAINER PROXY_DYNAMIC_DIR CERT_RESOLVER [BUILD_CMD] [MIN_FREE_GB].
# kawal-api and kawal-watch hold no secrets: they only read the chain. kawal-bot gets one, the Telegram bot token, from
# $KAWAL_KEYS_DIR/telegram-bot when the host has that file (decision 0067); without it the bot starts and idles.
set -euo pipefail
cd "$(dirname "$0")"
[ -r hos.env ] || { echo "deploy/hos.env missing"; exit 1; }
# shellcheck disable=SC1091
. ./hos.env
: "${KAWAL_DOMAIN:?}" "${KAWAL_NETWORK:?}" "${KAWAL_TRUST_PROXY:?}" "${KAWAL_DATA_DIR:?}" \
  "${PROXY_CONTAINER:?}" "${PROXY_DYNAMIC_DIR:?}" "${CERT_RESOLVER:?}"
BUILD_CMD=${BUILD_CMD:-docker build}   # an image builder that accepts `docker build` arguments
MIN_FREE_GB=${MIN_FREE_GB:-20}
export KAWAL_NETWORK KAWAL_TRUST_PROXY KAWAL_DATA_DIR
DC="docker compose -f compose.yaml"
URL="https://$KAWAL_DOMAIN"
HOLDER=kawal-undur
CTR=kawal-api

# Certificates use the HTTP-01 challenge: a name that does not resolve fails it and burns the CA's retry budget.
dns_ok() { getent ahosts "$KAWAL_DOMAIN" >/dev/null; }
health_code() { curl -s -m 20 -H 'x-kawal-internal: 1' -o /dev/null -w '%{http_code}' "$URL/healthz" || true; }
live_commit() { curl -s -m 20 -H 'x-kawal-internal: 1' "$URL/version.json" | sed -n 's/.*"commit":"\([0-9a-f]*\)".*/\1/p' || true; }
commit_of() { docker image inspect -f '{{index .Config.Labels "kawal.commit"}}' "kawal:$1"; }

hold_previous() {  # $1 = image ID the replaced container ran: keep it by ID in a stopped container
  local prev id=${1:-}
  prev=$(cat PREVIOUS_TAG 2>/dev/null) || { echo "note: first deploy, no rollback image yet"; return 0; }
  [ -n "$id" ] || id=$(docker image inspect -f '{{.Id}}' "kawal:$prev" 2>/dev/null) || id=""
  [ -n "$id" ] || { echo "WARNING: rollback image kawal:$prev not found; --rollback will fail" >&2; return 1; }
  docker rm -f "$HOLDER" >/dev/null 2>&1 || true
  docker tag "$id" "kawal:$prev"
  docker create --name "$HOLDER" --network none --restart no --label "kawal.tag=$prev" "kawal:$prev" >/dev/null
  echo "rollback image held: kawal:$prev (${id:7:12})"
}

case "${1:-}" in
  --status)
    $DC ps 2>/dev/null || docker ps -a --filter "name=^$CTR\$"
    echo "current $(cat CURRENT_TAG 2>/dev/null || echo -) · previous $(cat PREVIOUS_TAG 2>/dev/null || echo -)"
    docker inspect -f 'rollback holder: {{index .Config.Labels "kawal.tag"}}' "$HOLDER" 2>/dev/null || echo "rollback holder: none"
    echo "public /healthz $(health_code) · live commit $(live_commit)"; exit 0 ;;
  --rollback)
    dns_ok || { echo "$KAWAL_DOMAIN does not resolve, nothing was changed"; exit 1; }
    TAG=$(cat PREVIOUS_TAG 2>/dev/null) || { echo "no PREVIOUS_TAG"; exit 1; }
    if ! docker image inspect "kawal:$TAG" >/dev/null 2>&1; then
      id=$(docker inspect -f '{{.Image}}' "$HOLDER" 2>/dev/null) || { echo "image kawal:$TAG is gone"; exit 1; }
      docker tag "$id" "kawal:$TAG"
    fi
    [ -r CURRENT_TAG ] && cp CURRENT_TAG PREVIOUS_TAG ;;
  "")
    dns_ok || { echo "$KAWAL_DOMAIN does not resolve: create the DNS record first, nothing was changed"; exit 1; }
    [ -z "$(git -C .. status --porcelain --untracked-files=no)" ] || { echo "working tree not clean: commit first (the image is built from HEAD)"; exit 1; }
    free=$(df -BG --output=avail / | tail -1 | tr -dc 0-9)
    [ "$free" -ge "$MIN_FREE_GB" ] || { echo "less than ${MIN_FREE_GB} GB free on /, stopping"; exit 1; }
    commit=$(git -C .. rev-parse HEAD)
    TAG=${commit:0:7}-$(date -u +%Y%m%d%H%M)
    ctx=$(mktemp -d); trap 'rm -rf "$ctx"' EXIT
    git -C .. archive HEAD | tar -x -C "$ctx"   # clean tree: untracked and ignored files never reach the image
    $BUILD_CMD --label "kawal.commit=$commit" -t "kawal:$TAG" "$ctx"
    [ -r CURRENT_TAG ] && cp CURRENT_TAG PREVIOUS_TAG ;;
  *) echo "usage: deploy.sh [--rollback|--status]"; exit 2 ;;
esac

KAWAL_COMMIT=$(commit_of "$TAG")
[ -n "$KAWAL_COMMIT" ] || { echo "image kawal:$TAG has no kawal.commit label"; exit 1; }
export KAWAL_TAG=$TAG KAWAL_COMMIT
old_id=$(docker inspect -f '{{.Image}}' "$CTR" 2>/dev/null || true)

# The bot mounts only bot/ (decision 0074); made here so Docker does not create it as root.
mkdir -p "$KAWAL_DATA_DIR" "$KAWAL_DATA_DIR/bot"
KAWAL_TELEGRAM_TOKEN=""
if [ -n "${KAWAL_KEYS_DIR:-}" ] && [ -r "$KAWAL_KEYS_DIR/telegram-bot" ]; then KAWAL_TELEGRAM_TOKEN=$(tr -d '[:space:]' < "$KAWAL_KEYS_DIR/telegram-bot"); fi
export KAWAL_TELEGRAM_TOKEN
$DC up -d --force-recreate kawal-api kawal-watch kawal-bot
started=$SECONDS
echo "$TAG" > CURRENT_TAG

route=$(mktemp)
sed -e "s|@DOMAIN@|$KAWAL_DOMAIN|g" -e "s|@CERT_RESOLVER@|$CERT_RESOLVER|g" traefik.yaml.tmpl > "$route"
docker cp "$route" "$PROXY_CONTAINER:$PROXY_DYNAMIC_DIR/kawal.yaml"; rm -f "$route"

for _ in $(seq 40); do [ "$(docker inspect -f '{{.State.Health.Status}}' "$CTR")" = healthy ] && break; sleep 3; done
no_rollback=0; hold_previous "$old_id" || no_rollback=1

# Keep only the current and previous images of this project; the host disk is shared with other projects.
docker images kawal --format '{{.Tag}}' | grep -vxF -e "$TAG" -e "$(cat PREVIOUS_TAG 2>/dev/null || echo -)" \
  | sed 's/^/kawal:/' | xargs -r docker rmi >/dev/null 2>&1 || true

# A new route or certificate can take a little while: wait and retry before calling it a failure.
code=000; live=""
for _ in $(seq 9); do
  code=$(health_code); live=$(live_commit)
  [ "$code" = 200 ] && [ "$live" = "$KAWAL_COMMIT" ] && break
  sleep 10
done
# Every container must report healthy (Health.Status); each gets up to 120 s more from here, polled every 2 s.
unhealthy=""
for c in kawal-api kawal-watch kawal-bot; do
  st=starting
  for _ in $(seq 60); do st=$(docker inspect -f '{{.State.Health.Status}}' "$c" 2>/dev/null || echo missing); [ "$st" = healthy ] && break; sleep 2; done
  echo "$c $st, $((SECONDS - started)) s after start"
  [ "$st" = healthy ] || unhealthy="$unhealthy $c:$st"
done
echo "tag $TAG · public /healthz $code · live commit ${live:-?}"
[ "$code" = 200 ] && [ "$live" = "$KAWAL_COMMIT" ] || { echo "public site is not serving $TAG yet: check the certificate and route; undo with deploy/deploy.sh --rollback"; exit 1; }
for u in $unhealthy; do echo "${u%%:*} is ${u#*:}; undo with deploy/deploy.sh --rollback"; done
[ -z "$unhealthy" ] || exit 1
[ "$no_rollback" = 0 ] || { echo "live, but no rollback image is held (warning above)"; exit 1; }
