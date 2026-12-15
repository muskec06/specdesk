#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# End-to-end check of the packaged product (faz-9/08c, nightly): the compose example from a
# clean start, `admin init`, a browser session against the container, backup, a fresh
# database restored from that backup, and the demo's scheduled reset. Leaves nothing running.
# Needs Docker, the specdesk:dev image (docker compose build) and Playwright (scripts/e2e-ui.mjs).
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
dc() { docker compose -p specdesk-e2e "$@"; }
demo() { DEMO_PORT=8091 DEMO_RESET_MINUTES=1 docker compose -f deploy/demo/docker-compose.yml -p specdesk-e2e-demo "$@"; }
trap 'status=$?; [ $status -ne 0 ] && dc logs --tail 40 specdesk; dc down -v -t 1 >/dev/null 2>&1; demo down -v -t 1 >/dev/null 2>&1; rm -rf "$tmp"; exit $status' EXIT
base=http://127.0.0.1:8080
api=$base/api/v1
cli() { dc exec -T -e SPECDESK_PASSWORD=e2e-password specdesk node /opt/specdesk/bin/specdesk.js "$@"; }
login() {
  curl -fsS -H 'content-type: application/json' \
    -d '{"email":"e2e@example.test","password":"e2e-password"}' "$api/_auth/login" |
    sed -E 's/.*"token":"([^"]+)".*/\1/'
}

# 1. Clean start, first admin, a browser session.
dc down -v -t 1 >/dev/null 2>&1 || true
dc up -d --wait --wait-timeout 180 >/dev/null 2>&1
cli admin init /app --email e2e@example.test >/dev/null
node scripts/e2e-ui.mjs "$base" e2e@example.test e2e-password

# 2. Backup, wipe both volumes, restore into the fresh database, sign in again.
cli admin backup /app --out /data/e2e.sdbackup >/dev/null
dc cp specdesk:/data/e2e.sdbackup "$tmp/e2e.sdbackup"
dc down -v -t 5 >/dev/null 2>&1
dc up -d --wait --wait-timeout 180 >/dev/null 2>&1
dc cp "$tmp/e2e.sdbackup" specdesk:/tmp/e2e.sdbackup
cli admin restore /app /tmp/e2e.sdbackup >/dev/null
token=$(login)
curl -fsS -H "authorization: Bearer $token" "$api/supplier?supplier_name=E2E%20Supplier" | grep -q '"supplier_name":"E2E Supplier"'
echo "e2e restore ok: the supplier made in the browser came back from the backup"
dc down -v -t 5 >/dev/null 2>&1

# 3. Demo: a write disappears at the scheduled reset.
demo up -d --wait --wait-timeout 180 >/dev/null 2>&1
dapi=http://127.0.0.1:8091/api/v1
dtoken=$(curl -fsS -H 'content-type: application/json' -d '{"role":"buyer"}' "$dapi/_demo/login" |
  sed -E 's/.*"token":"([^"]+)".*/\1/')
count() { curl -fsS -H "authorization: Bearer $dtoken" "$dapi/supplier" 2>/dev/null | grep -o '"supplier_name"' | wc -l; }
before=$(count)
curl -fsS -H "authorization: Bearer $dtoken" -H 'content-type: application/json' \
  -d '{"supplier_name":"Demo Visitor"}' "$dapi/supplier" >/dev/null
[ "$(count)" -eq $((before + 1)) ]
for _ in $(seq 1 30); do
  sleep 5
  dtoken=$(curl -fsS -H 'content-type: application/json' -d '{"role":"buyer"}' "$dapi/_demo/login" |
    sed -E 's/.*"token":"([^"]+)".*/\1/')
  [ "$(count)" -eq "$before" ] && break
done
[ "$(count)" -eq "$before" ]
echo "e2e check ok: init, browser, backup and restore, demo reset"
