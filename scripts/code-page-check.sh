#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# A page that is code, with a library of the app's own, in the image (D-418): the app folder is
# mounted alone with its node_modules; the page's code and styles are served apart from the start.
# Needs the image specdesk:dev (scripts/docker-check.sh builds it). Leaves nothing running.
# With SERVE="node packages/cli/bin/specdesk.js" it checks that CLI instead of the image.
set -euo pipefail
cd "$(dirname "$0")/.."
app=$(mktemp -d)
port=8091
trap 'status=$?; if [ -n "${SERVE:-}" ]; then kill $pid; else docker rm -f specdesk-code-check >/dev/null 2>&1; fi; rm -rf "$app"; exit $status' EXIT
cp -r examples/workshop/{app.yaml,objects,views,components,hooks} "$app"/
# As the docs say: installed in the app's folder.
npm install --prefix "$app" --no-save --no-audit --no-fund --ignore-scripts --loglevel error uplot@1.6.32 >/dev/null
chmod -R a+rX "$app"
if [ -n "${SERVE:-}" ]; then
  $SERVE serve "$app" --demo --port $port >/dev/null 2>&1 &
  pid=$!
else
  docker run -d --name specdesk-code-check -p $port:8080 -v "$app:/app:ro" specdesk:dev \
    serve /app --demo >/dev/null
fi
base=http://127.0.0.1:$port
for _ in $(seq 60); do
  curl -fsS "$base/api/v1/_health" >/dev/null 2>&1 && break
  sleep 1
done
start=$(curl -fsS "$base/_app-components/components.js")
if grep -q uPlot <<<"$start"; then echo 'the library came with the start' && exit 1; fi
parts=$(grep -oE 'parts/heat_lines-[A-Za-z0-9_-]+\.(js|css)' <<<"$start" | sort -u)
[ "$(wc -l <<<"$parts")" -eq 2 ]
for p in $parts; do
  curl -fsS "$base/_app-components/$p" | grep -qi uplot
done
echo "code page check ok: code and styles of the library served with the page alone"
