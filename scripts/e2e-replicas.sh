#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# End-to-end check of two replicas behind a proxy (faz-13/04b, faz-13/06; nightly): both
# start and migrate together, requests reach both, the sign-in limit is shared, a request id
# comes back, sign-in through a mock OIDC provider works across replicas, a live stream gets
# the writes of both replicas, one replica writes
# each scheduled backup, and the service keeps answering when one replica stops. Leaves
# nothing running.
# Needs Docker and the specdesk:dev image (docker compose build).
set -euo pipefail
cd "$(dirname "$0")/.."
dc() {
  PROXY_PORT=8090 docker compose -p specdesk-e2e-replicas \
    -f deploy/replicas/docker-compose.yml -f deploy/e2e/replicas.yml "$@"
}
jar=$(mktemp)
stream=$(mktemp)
trap 'status=$?; [ $status -ne 0 ] && dc logs --tail 30; kill %1 2>/dev/null || true; dc down -v -t 1 >/dev/null 2>&1; rm -f "$jar" "$stream"; exit $status' EXIT
api=http://127.0.0.1:8090/api/v1
cli() { dc exec -T -e SPECDESK_PASSWORD=e2e-password specdesk-a node /opt/specdesk/bin/specdesk.js "$@"; }
login() {
  curl -sS -o /dev/null -w '%{http_code}' -H 'content-type: application/json' \
    -d "{\"email\":\"e2e@example.test\",\"password\":\"$1\"}" "$api/_auth/login"
}
served() { # requests of a route counted by one replica's /metrics
  dc exec -T "$1" wget -qO- http://127.0.0.1:8080/metrics |
    awk -v r="route=\"$2\"" 'index($0, "specdesk_http_requests_total") == 1 && index($0, r) { n += $NF } END { print n + 0 }'
}

# 1. Both replicas start against an empty database at the same time (migration lock).
dc down -v -t 1 >/dev/null 2>&1 || true
dc up -d --wait --wait-timeout 240 >/dev/null 2>&1
cli admin init /app --email e2e@example.test >/dev/null

# 2. Requests through the proxy reach both replicas; each answer has a request id.
for _ in $(seq 1 10); do curl -fsS -o /dev/null "$api/_brand"; done
a=$(served specdesk-a /api/v1/_brand)
b=$(served specdesk-b /api/v1/_brand)
[ "$a" -gt 0 ] && [ "$b" -gt 0 ] && [ $((a + b)) -eq 10 ]
curl -fsS -D - -o /dev/null "$api/_health" | grep -qi '^x-request-id: [0-9a-f-]\{36\}'
echo "replicas: requests spread $a/$b, x-request-id returned"

# 3. Five wrong passwords over both replicas block the right one on either.
for _ in $(seq 1 5); do [ "$(login wrong)" = 401 ]; done
[ "$(login e2e-password)" = 429 ]
[ "$(login e2e-password)" = 429 ]
echo "replicas: sign-in limit shared"

# 4. Sign-in through the OIDC provider (PUBLIC_URL is localhost:8090): the flow cookie set
# by one replica is read by whichever answers the callback; the session then works.
web=http://localhost:8090/api/v1
curl -fsS -o /dev/null -L -c "$jar" -b "$jar" --connect-to mock-oidc:9000:127.0.0.1:9000 \
  "$web/_auth/oidc/start?next=/"
curl -fsS -b "$jar" "$web/_auth/me" | grep -q '"email":"e2e@example.test"'
curl -fsS http://127.0.0.1:9000/stats | grep -q '"tokens":1'
echo "replicas: OIDC sign-in ok"

# 4b. Live changes (faz-15/04b): a stream held by one replica gets the writes that both
# replicas take (Postgres LISTEN/NOTIFY), through the proxy.
curl -sSN -b "$jar" "$web/_live" >"$stream" &
for _ in $(seq 1 50); do grep -q ': connected' "$stream" && break; sleep 0.2; done
w0=$(($(served specdesk-a /api/v1/:object) + $(served specdesk-b /api/v1/:object)))
for i in $(seq 1 6); do
  curl -fsS -o /dev/null -b "$jar" -H 'content-type: application/json' \
    -d "{\"supplier_name\":\"Live $i\"}" "$web/supplier"
done
for _ in $(seq 1 50); do [ "$(grep -c '^event: change' "$stream")" -ge 6 ] && break; sleep 0.2; done
[ "$(grep -c '^event: change' "$stream")" -eq 6 ]
wa=$(served specdesk-a /api/v1/:object)
wb=$(served specdesk-b /api/v1/:object)
[ "$wa" -gt 0 ] && [ "$wb" -gt 0 ] && [ $((wa + wb - w0)) -eq 6 ]
kill %1
echo "replicas: live stream got 6 writes from both replicas"

# 5. Backups every minute (BACKUP_SCHEDULE in the e2e override): one replica writes each.
for _ in $(seq 1 90); do
  n=$(dc exec -T db psql -U specdesk -tAc "SELECT count(*) FROM sd_core.job_runs WHERE name = 'sd:backup' AND status = 'ok'")
  [ "$n" -ge 2 ] && break
  sleep 2
done
[ "$n" -ge 2 ]
dup=$(dc exec -T db psql -U specdesk -tAc "SELECT count(*) - count(DISTINCT date_trunc('minute', started_at)) FROM sd_core.job_runs WHERE name = 'sd:backup'")
[ "$dup" -eq 0 ]
dc exec -T specdesk-b node /opt/specdesk/bin/specdesk.js admin backups | tail -1 | grep -q 'backup(s) in /backups'
echo "replicas: $n scheduled backups, one writer each minute"

# 6. One replica stops; the proxy sends everything to the other.
dc stop -t 5 specdesk-a >/dev/null 2>&1
for _ in $(seq 1 6); do curl -fsS -o /dev/null "$api/_health"; done
echo "e2e replicas ok: migrate together, spread, shared limit, OIDC, live, backups, failover"
