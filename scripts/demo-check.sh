#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Demo recipe check (faz-9/05b): start deploy/demo, sign in with one click over HTTP,
# read sample data, see the write guardrails. Leaves nothing running.
set -euo pipefail
cd "$(dirname "$0")/.."
dc() { DEMO_PORT=8090 docker compose -f deploy/demo/docker-compose.yml -p specdesk-demo-check "$@"; }
trap 'status=$?; [ $status -ne 0 ] && dc logs --tail 40 demo; dc down -v -t 1 >/dev/null 2>&1; exit $status' EXIT
dc up -d --wait --wait-timeout 120 >/dev/null 2>&1
base=http://127.0.0.1:8090/api/v1
curl -fsS "$base/_demo" | grep -q '"roles":\["requester","buyer","approver"\]'
login=$(curl -fsS -H 'content-type: application/json' -d '{"role":"buyer"}' "$base/_demo/login")
token=$(echo "$login" | sed -E 's/.*"token":"([^"]+)".*/\1/')
rows=$(curl -fsS -H "authorization: Bearer $token" "$base/supplier" | grep -o '"supplier_name"' | wc -l)
[ "$rows" -eq 12 ]
code=$(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $token" \
  -H 'content-type: application/json' -d '{"name":"x"}' "$base/_auth/keys")
[ "$code" = 403 ]
curl -fsS http://127.0.0.1:8090/ | grep -q '<div id="root">'
echo "demo check ok: one-click login, sample data, no keys, UI"
