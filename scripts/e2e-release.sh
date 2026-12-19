#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Release candidate check (faz-14/05): on fresh clones, as a new user would.
#   1. The 0.1.0 compose example (built from its commit) gets data.
#   2. The quick start of docs/site/install.md on a fresh clone of HEAD (`docker compose up
#      -d --build`) starts on that same database: the upgrade migrates it, the data and the
#      password are still there, /_health reports the new version.
#   3. The quick start from nothing: a clean database, `admin init` as the docs say.
# Leaves nothing running. Needs Docker and git; SPECDESK_BUILD_CA=<file> adds a CA bundle to
# the image builds (behind a TLS proxy). Usage: scripts/e2e-release.sh [old-ref]
set -euo pipefail
cd "$(dirname "$0")/.."
old_ref=${1:-a8ff664} # faz-9/09: version 0.1.0
repo=$(pwd)
head=$(git rev-parse HEAD)
want=$(node -p "require('./packages/cli/package.json').version")
tmp=$(mktemp -d)
project=specdesk-release
dc() { docker compose -p "$project" "$@"; }
at() { (cd "$1" && shift && dc "$@"); }
trap 'status=$?; [ $status -ne 0 ] && at "$tmp/new" logs --tail 40 specdesk 2>/dev/null; for d in old new; do [ -d "$tmp/$d" ] && at "$tmp/$d" down -v -t 1 >/dev/null 2>&1; done; rm -rf "$tmp"; exit $status' EXIT

clone() {
  git clone -q --no-checkout "$repo" "$tmp/$1"
  git -C "$tmp/$1" checkout -q "$2"
  if [ -n "${SPECDESK_BUILD_CA:-}" ]; then
    cp "$SPECDESK_BUILD_CA" "$tmp/$1/.build-ca.crt"
    printf '%s\n' 'services:' '  specdesk:' '    image: specdesk:release-'"$1" \
      '    build: { secrets: [ca] }' 'secrets:' '  ca: { file: ./.build-ca.crt }' \
      > "$tmp/$1/docker-compose.override.yml"
  else
    printf '%s\n' 'services:' '  specdesk:' '    image: specdesk:release-'"$1" \
      > "$tmp/$1/docker-compose.override.yml"
  fi
}
api=http://127.0.0.1:8080/api/v1
cli() { at "$1" exec -T -e SPECDESK_PASSWORD=release-password specdesk node /opt/specdesk/bin/specdesk.js "${@:2}"; }
login() {
  curl -fsS -H 'content-type: application/json' \
    -d '{"email":"rc@example.test","password":"release-password"}' "$api/_auth/login" |
    sed -E 's/.*"token":"([^"]+)".*/\1/'
}

# 1. The 0.1.0 example with a supplier in it.
clone old "$old_ref"
at "$tmp/old" up -d --build --wait --wait-timeout 300 >/dev/null 2>&1
curl -fsS "$api/_health" | grep -q '"version":"0.1.0"'
cli "$tmp/old" admin init /app --email rc@example.test >/dev/null
token=$(login)
curl -fsS -H "authorization: Bearer $token" -H 'content-type: application/json' \
  -d '{"supplier_name":"Before Upgrade"}' "$api/supplier" >/dev/null
at "$tmp/old" down -t 5 >/dev/null 2>&1 # keeps the volumes
echo "release: 0.1.0 example running with data"

# 2. The documented quick start on a fresh clone of HEAD, on that database.
clone new "$head"
at "$tmp/new" up -d --build --wait --wait-timeout 300 >/dev/null 2>&1
curl -fsS "$api/_health" | grep -q "\"version\":\"$want\""
token=$(login)
curl -fsS -H "authorization: Bearer $token" "$api/supplier?supplier_name=Before%20Upgrade" |
  grep -q '"supplier_name":"Before Upgrade"'
curl -fsS -H "authorization: Bearer $token" -H 'content-type: application/json' \
  -d '{"supplier_name":"After Upgrade"}' "$api/supplier" >/dev/null
echo "release: upgraded 0.1.0 -> $want; data and sign-in kept"

# 3. The quick start from nothing, as docs/site/install.md writes it.
at "$tmp/new" down -v -t 5 >/dev/null 2>&1
at "$tmp/new" up -d --wait --wait-timeout 300 >/dev/null 2>&1
out=$(at "$tmp/new" exec -T specdesk node /opt/specdesk/bin/specdesk.js admin init /app --email you@example.com)
pw=$(printf '%s\n' "$out" | sed -nE 's/^password ([^ ]+)$/\1/p')
[ -n "$pw" ]
curl -fsS -H 'content-type: application/json' \
  -d "{\"email\":\"you@example.com\",\"password\":\"$pw\"}" "$api/_auth/login" | grep -q '"token"'
curl -fsS http://127.0.0.1:8080/ | grep -qi '<!doctype html>'
echo "release ok: fresh quick start and upgrade from $old_ref"
