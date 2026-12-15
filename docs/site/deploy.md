# Deploying specdesk

One image serves any app (D-118); `specdesk serve` reads its settings from the
environment (D-119). A flag wins over its variable, which wins over the default.
`specdesk serve --print-config` prints the result with secrets hidden.

## Settings

| Variable | Flag | Default | Meaning |
| --- | --- | --- | --- |
| `PORT` | `--port` | `3000` (image: `8080`) | HTTP port |
| `HOST` | `--host` | `127.0.0.1` (image: `0.0.0.0`) | address to listen on |
| `DATABASE_URL` | `--pglite <path>` instead | – | PostgreSQL URL, e.g. `postgres://app:pw@db:5432/app` |
| `FILES_DIR` | `--files` | `<pglite>.files` or `./files` (image: `/data/files`) | attachment storage |
| `PUBLIC_URL` | – | – | public address; an `https://` one makes the session cookie `Secure` |
| `LOG_LEVEL` | – | `info` when `NODE_ENV=production`, else `warn` | `silent`, `error`, `warn`, `info`, `debug` |
| `TRUST_PROXY` | – | `false` | trust `X-Forwarded-*`: `true`, a hop count or addresses (`10.0.0.0/8`) |

## Operations

- **Health:** `GET /api/v1/_health` needs no token and checks the database:
  `{"status":"ok","app":"purchasing","version":"0.0.0","objects":4}`, or 503 with
  `"status":"down"`.
- **Logs:** one JSON line per request start and end on stdout (method, path, status, time).
  Query strings, bodies, headers and tokens are never logged.
- **Shutdown:** on `SIGTERM`/`SIGINT` the server stops accepting connections, lets running
  requests and a running scheduled job finish (at most 10 s), then closes the database pool.
  A second signal stops at once.
- **First run:** `specdesk admin init <app-dir> --email you@example.com [--tenant <name>]`
  creates the first tenant and an admin with every app role and prints a generated
  password once (or uses `SPECDESK_PASSWORD`). It refuses a database that has tenants.

```bash
docker compose up -d --build
docker compose exec specdesk node /opt/specdesk/bin/specdesk.js admin init /app --email you@example.com
```

## Backup, restore and upgrades

- **Backup:** `specdesk admin backup <app-dir> --out app.sdbackup` writes one gzip file of
  JSON lines: the platform tables, the app's tables (one consistent snapshot) and the
  attachment files (`--files` or `FILES_DIR`). The format is the same for PostgreSQL and
  PGlite, so a backup moves between them. `pg_dump` still works for whole-database copies.
- **Restore:** `specdesk admin restore <app-dir> app.sdbackup` into an empty database:
  it migrates to the current spec, then inserts the rows (columns the spec dropped are
  listed and skipped) and the files, in one transaction. A database with tenants is refused (BK004).
- **Upgrades:** the platform tables carry a version in `sd_core.meta`. A newer specdesk
  upgrades an older database on start (`serve --migrate`) or with `db apply`; an older
  specdesk refuses a newer database (`PL010`) and changes nothing. Take a backup first.

```bash
docker compose exec specdesk node /opt/specdesk/bin/specdesk.js admin backup /app --out /data/app.sdbackup
```
