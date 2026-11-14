#!/usr/bin/env bash
# Single test entry point for Kawal: lint, type check, offline unit tests, i18n parity, forge tests without fork.
# Each step runs only once the part it checks exists, so the gate stays green while the repo grows.
# Live-RPC suites (fork, spike) are NOT run here; see contracts/test/fork and contracts/test/spike.
set -euo pipefail

cd "$(dirname "$0")/.."

# Never let git variables from a calling hook point tests at another repository.
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE

step() { printf '== %s\n' "$*"; }
fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }

# Node 22 is required; prefer an nvm install when the default node is older.
node_major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
if [ "$(node_major)" -lt 22 ]; then
  for d in "$HOME"/.nvm/versions/node/v22*/bin; do
    [ -x "$d/node" ] && PATH="$d:$PATH"
  done
fi

ran=0

workspaces=$(find apps packages -mindepth 2 -maxdepth 2 -name package.json 2>/dev/null | sort || true)
if [ -n "$workspaces" ]; then
  [ "$(node_major)" -ge 22 ] || fail "Node 22 or newer is required"
  command -v pnpm >/dev/null || fail "pnpm is required"
  if [ ! -d node_modules ]; then
    step "pnpm install (frozen lockfile)"
    pnpm install --frozen-lockfile --reporter=silent
  fi
  step "lint"
  pnpm -r --if-present run lint
  step "type check"
  pnpm -r --if-present run typecheck
  step "unit tests (offline)"
  pnpm -r --if-present run test
  ran=1
fi

if [ -d config/i18n ]; then
  step "i18n key parity"
  [ -f scripts/check-i18n.mjs ] || fail "config/i18n exists but scripts/check-i18n.mjs is missing"
  node scripts/check-i18n.mjs
  ran=1
fi

if [ -f contracts/foundry.toml ]; then
  command -v forge >/dev/null || fail "forge is required for contracts/"
  step "forge test (no fork)"
  (cd contracts && forge test --no-match-path 'test/{fork,spike}/**' -q)
  ran=1
fi

[ "$ran" = 1 ] || step "nothing to test yet"
echo "gate tests OK"
