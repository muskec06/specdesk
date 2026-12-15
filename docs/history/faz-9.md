# Phase 9 — history

Old handoff notes moved out of STATUS.md.

### 01-docker-image — done (74967a9)
- Has: Dockerfile (node:22-slim build → node:22-alpine runtime, pnpm deploy of the CLI + dist-app, user node), docker-compose.yml (postgres 17 + purchasing at /app, port 8080), .dockerignore, scripts/docker-check.sh, public GET /api/v1/_health (server/app.ts)
- Next step uses: env DATABASE_URL, PORT; CMD `serve /app --host 0.0.0.0 --migrate --files /data/files`
- Run: docker build -t specdesk:dev . && scripts/docker-check.sh
- Decision: D-118. Image ~330 MB on disk (node binary 124 MB), ~90 MB compressed; the < 250 MB target holds only compressed.
- Open: local builds behind the TLS proxy need `--network host --secret id=ca,src=<bundle>`; UI libraries ship with the CLI (ui package deps).

### 02-production-config — done (1f8b5c1)
- Has: cli/src/config.ts (serveConfig, configText, redactUrl, SETTINGS), serve --print-config; server options logLevel/logStream/trustProxy/secureCookies/version; host.close(graceMs) drains; JobRunner.stop() awaits the running tick; admin init (PL009); docs/deploy.md
- Next step uses: docs/deploy.md (operations section) and the image env (HOST, FILES_DIR) for backup/upgrade docs
- Run: npx vitest run packages/server/src/production.test.ts packages/cli/src/config.test.ts ; scripts/docker-check.sh
- Decision: D-119 (flags > env > defaults; logs carry no query/body/headers).
- Open: no request id correlation with hook errors yet; LOG_LEVEL debug adds nothing beyond Fastify's own lines.
