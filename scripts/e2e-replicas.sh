#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# End-to-end check of two replicas behind a proxy (faz-13/04b, nightly): both start and
# migrate together, requests reach both, the sign-in limit is shared, a request id comes
# back, and the service keeps answering when one replica stops. Leaves nothing running.
# Needs Docker and the specdesk:dev image (docker compose build).
set -euo pipefail
cd "$(dirname "$0")/.."
dc() { PROXY_PORT=8090 docker compose -f deploy/replicas/docker-compose.yml -p specdesk-e2e-replicas "$@"; }
trap 'status=$?; [ $status -ne 0 ] && dc logs --tail 30; dc down -v -t 1 >/dev/null 2>&1; exit $status' EXIT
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

# 4. One replica stops; the proxy sends everything to the other.
dc stop -t 5 specdesk-a >/dev/null 2>&1
for _ in $(seq 1 6); do curl -fsS -o /dev/null "$api/_health"; done
echo "e2e replicas ok: migrate together, spread, shared limit, failover"
