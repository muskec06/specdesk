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
curl -fsS http://127.0.0.1:8080/api/v1/_health | grep -q '"objects":4'
cli() { dc exec -T -e SPECDESK_PASSWORD=check-password specdesk node /opt/specdesk/bin/specdesk.js "$@"; }
cli admin init /app --email check@example.test >/dev/null
login=$(curl -fsS -H 'content-type: application/json' \
  -d '{"email":"check@example.test","password":"check-password"}' \
  http://127.0.0.1:8080/api/v1/_auth/login)
token=$(echo "$login" | sed -E 's/.*"token":"([^"]+)".*/\1/')
curl -fsS -H "authorization: Bearer $token" http://127.0.0.1:8080/api/v1/supplier >/dev/null
curl -fsS http://127.0.0.1:8080/ | grep -q '<div id="root">'
cli admin backup /app --out /data/check.sdbackup | grep -q ' 0 files$'
dc stop -t 20 specdesk >/dev/null 2>&1
dc logs specdesk | grep -q 'SIGTERM: finishing running requests'
[ "$(docker inspect -f '{{.State.ExitCode}}' "$(dc ps -aq specdesk)")" = 0 ]
echo "docker check ok: health, init, login, list, UI, backup, graceful stop"
