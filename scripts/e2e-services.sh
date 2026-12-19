#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Real-services e2e (faz-14/04a, nightly): the compose example with Keycloak, Prometheus and
# Jaeger. A browser signs in through Keycloak; Prometheus scrapes /metrics with the token;
# Jaeger receives a request trace with database spans over OTLP.
# Leaves nothing running. Needs Docker, the specdesk:dev image and Playwright's Chromium.
set -euo pipefail
cd "$(dirname "$0")/.."
dc() { docker compose -p specdesk-e2e-services -f docker-compose.yml -f deploy/e2e/services.yml "$@"; }
trap 'status=$?; [ $status -ne 0 ] && dc logs --tail 40 specdesk keycloak; dc down -v -t 1 >/dev/null 2>&1; exit $status' EXIT
cli() { dc exec -T -e SPECDESK_PASSWORD=unused-password specdesk node /opt/specdesk/bin/specdesk.js "$@"; }

dc down -v -t 1 >/dev/null 2>&1 || true
dc up -d --wait --wait-timeout 300 >/dev/null 2>&1
cli admin init /app --email kc@example.test >/dev/null

# 1. Keycloak sign-in in a browser (the account exists in specdesk and in Keycloak).
node scripts/e2e-sso.mjs http://127.0.0.1:8080 kc-user kc-password-1

# 2. Prometheus scrapes /metrics with METRICS_TOKEN.
q() { curl -fsS --get --data-urlencode "query=$1" http://127.0.0.1:9090/api/v1/query; }
for _ in $(seq 1 30); do
  q 'up{job="specdesk"}' | grep -q '"value":\[[0-9.]*,"1"\]' && break
  sleep 2
done
q 'up{job="specdesk"}' | grep -q '"value":\[[0-9.]*,"1"\]'
q 'sum(specdesk_http_requests_total)' | grep -q '"value":\['
echo "services: Prometheus scrapes /metrics with the token"

# 3. Jaeger got a server span of a request with database spans inside it (OTLP/HTTP).
traces() { curl -fsS "http://127.0.0.1:16686/api/traces?service=specdesk-e2e&limit=100"; }
check_traces() {
  python3 -c '
import json, sys
spans = [s for t in json.load(sys.stdin)["data"] for s in t["spans"]]
tags = lambda s: {t["key"]: t["value"] for t in s["tags"]}
server = [s for s in spans if tags(s).get("span.kind") == "server"]
db = [s for s in spans if "db.statement" in tags(s)]
inside = [s for s in db if any(r["spanID"] in {x["spanID"] for x in server} for r in s["references"])]
sys.exit(0 if server and inside else 1)
'
}
for _ in $(seq 1 30); do traces | check_traces && break; sleep 2; done
traces | check_traces
echo "services: Jaeger received request spans with database spans inside"

# 4. A scheduled job run (the minutely backup) is a root span with its statements inside.
check_job() {
  python3 -c '
import json, sys
spans = [s for t in json.load(sys.stdin)["data"] for s in t["spans"]]
jobs = {s["spanID"] for s in spans if s["operationName"] == "job sd:backup"}
inside = [s for s in spans if any(r["spanID"] in jobs for r in s["references"])]
sys.exit(0 if jobs and inside else 1)
'
}
job_traces() { curl -fsS "http://127.0.0.1:16686/api/traces?service=specdesk-e2e&operation=job%20sd%3Abackup&limit=5"; }
for _ in $(seq 1 60); do job_traces | check_job && break; sleep 3; done
job_traces | check_job
echo "services: Jaeger received a backup job span with database spans inside"
echo "e2e services ok: Keycloak sign-in, Prometheus scrape, OTLP traces, job spans"
