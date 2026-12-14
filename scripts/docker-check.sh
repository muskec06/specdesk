#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Container check (faz-9/01): start the compose example, wait for /_health,
# create a tenant and a user in the container, log in over HTTP. Leaves nothing running.
set -euo pipefail
cd "$(dirname "$0")/.."
dc() { docker compose -p specdesk-check "$@"; }
trap 'status=$?; [ $status -ne 0 ] && dc logs --tail 40 specdesk; dc down -v -t 1 >/dev/null 2>&1; exit $status' EXIT
dc up -d --wait --wait-timeout 120 >/dev/null 2>&1
curl -fsS http://127.0.0.1:8080/api/v1/_health | grep -q '"status":"ok"'
cli() { dc exec -T -e SPECDESK_PASSWORD=check-password specdesk node /opt/specdesk/bin/specdesk.js "$@"; }
tenant=$(cli admin create-tenant Check | awk '{print $2}')
cli admin create-user check@example.test >/dev/null
cli admin add-member "$tenant" check@example.test buyer >/dev/null
login=$(curl -fsS -H 'content-type: application/json' \
  -d '{"email":"check@example.test","password":"check-password"}' \
  http://127.0.0.1:8080/api/v1/_auth/login)
token=$(echo "$login" | sed -E 's/.*"token":"([^"]+)".*/\1/')
curl -fsS -H "authorization: Bearer $token" http://127.0.0.1:8080/api/v1/supplier >/dev/null
curl -fsS http://127.0.0.1:8080/ | grep -q '<div id="root">'
echo "docker check ok: health, login, list, UI"
