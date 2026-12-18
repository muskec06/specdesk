#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Integrations e2e (faz-11/05, nightly): the compose example with Mailpit and a webhook
# receiver. A buyer submits a purchase order; the approver gets the notification email and
# the receiver gets the signed purchase_order.submit webhook. Leaves nothing running.
# Needs Docker and the specdesk:dev image (docker compose build).
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
export E2E_APP=$tmp/app
dc() { docker compose -p specdesk-e2e-int -f docker-compose.yml -f deploy/e2e/integrations.yml "$@"; }
trap 'status=$?; [ $status -ne 0 ] && dc logs --tail 40 specdesk receiver; dc down -v -t 1 >/dev/null 2>&1; rm -rf "$tmp"; exit $status' EXIT

# The purchasing example plus a webhook on submit.
mkdir -p "$E2E_APP"
cp -r examples/purchasing/{app.yaml,objects,views,hooks,components,assets} "$E2E_APP"/
cat >> "$E2E_APP/app.yaml" <<'YAML'
webhooks:
  e2e_receiver:
    url: ${E2E_HOOK_URL}/hook
    on: [purchase_order.submit]
    secret_env: E2E_WEBHOOK_SECRET
YAML
chmod -R a+rX "$tmp"

api=http://127.0.0.1:8080/api/v1
cli() { dc exec -T -e SPECDESK_PASSWORD=e2e-password specdesk node /opt/specdesk/bin/specdesk.js "$@"; }
login() {
  curl -fsS -H 'content-type: application/json' -d "{\"email\":\"$1\",\"password\":\"e2e-password\"}" \
    "$api/_auth/login" | sed -E 's/.*"token":"([^"]+)".*/\1/'
}
post() { curl -fsS -H "authorization: Bearer $token" -H 'content-type: application/json' -d "$2" "$api$1"; }
id() { sed -E 's/^\{"data":\{"id":"([0-9a-f-]{36})".*/\1/'; }

dc down -v -t 1 >/dev/null 2>&1 || true
dc up -d --wait --wait-timeout 180 >/dev/null 2>&1
tenant=$(cli admin init /app --email buyer@e2e.test | sed -nE 's/.*tenant ([0-9a-f-]{36}).*/\1/p' | head -1)
cli admin create-user approver@e2e.test --name 'Ann Approver' >/dev/null
cli admin add-member "$tenant" approver@e2e.test approver >/dev/null

token=$(login buyer@e2e.test)
sup=$(post /supplier '{"supplier_name":"E2E Supplier"}' | id)
item=$(post /item '{"item_code":"E2E-1","item_name":"Bolt"}' | id)
po=$(post /purchase_order "{\"supplier\":\"$sup\",\"lines\":[{\"item\":\"$item\",\"qty\":10,\"price\":\"2.50\"}]}")
po_id=$(echo "$po" | id)
version=$(echo "$po" | sed -E 's/.*"version":([0-9]+).*/\1/')
post "/purchase_order/$po_id/_transition/submit" "{\"version\":$version}" | grep -q '"status":"pending_approval"'

# Mail: the approver's notification with the record link. Webhook: signed submit event.
for _ in $(seq 1 30); do
  mail=$(curl -fsS 'http://127.0.0.1:8025/api/v1/search?query=to:approver@e2e.test' || true)
  hooks=$(curl -fsS http://127.0.0.1:9090/received || true)
  echo "$mail" | grep -q 'needs approval' && echo "$hooks" | grep -q '"event":"purchase_order.submit"' && break
  sleep 2
done
echo "$mail" | grep -q 'needs approval' || { echo "no approval email: $mail"; exit 1; }
msg=$(echo "$mail" | sed -E 's/.*"ID":"([^"]+)".*/\1/')
curl -fsS "http://127.0.0.1:8025/api/v1/message/$msg" | grep -q "/purchase_order/$po_id" ||
  { echo 'the email has no record link'; exit 1; }
echo "$hooks" | grep -q '"event":"purchase_order.submit","delivery":"[^"]*","signed":true' ||
  { echo "no signed webhook: $hooks"; exit 1; }
echo "$hooks" | grep -q "\"$po_id\"" || { echo "webhook without the record: $hooks"; exit 1; }
echo "e2e integrations ok: approval email with link, signed webhook on submit"
