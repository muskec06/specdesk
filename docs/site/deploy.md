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
| `SPECDESK_PACKAGES` | | `-` (image: `/opt/specdesk/packages-apps`) | more folders searched for app packages by name, a path list ([Packages](packages.md)) |
| `DEMO_RESET_MINUTES` | `--demo` | `60` | demo mode only: minutes between data resets; `0` never resets |
| `TRUST_PROXY` | – | `false` | trust `X-Forwarded-*`: `true`, a hop count or addresses (`10.0.0.0/8`) |
| `QUERY_TIMEOUT` | – | `30` | seconds a query of a request may take on PostgreSQL; reports, exports, prints and imports have ten times that; `0` is no limit |
| `SMTP_URL` | – | – | `smtp://user:pass@host:587` or `smtps://…:465`; sends emails ([Email](email.md)); `file:<folder>` writes them as files |
| `MAIL_FROM` | – | – | sender address, required with `SMTP_URL` |
| `EMAILS_PER_HOUR` | – | `100` | [emails that go by themselves](email.md#emails-that-go-by-themselves), for each organisation; the others wait |
| `WEBHOOK_ALLOW_PRIVATE` | – | `false` | `true` lets [webhooks](webhooks.md) and [routes](routes.md#asking-another-server) call private and loopback addresses |
| `OIDC_ISSUER` | – | – | OpenID Connect provider; turns on "Sign in with …" and needs `PUBLIC_URL` ([Sign-in](sign-in.md)) |
| `OIDC_CLIENT_ID` | – | – | client id registered at the provider |
| `OIDC_CLIENT_SECRET` | – | – | client secret (confidential clients); never printed |
| `OIDC_NAME` | – | `SSO` | provider name on the sign-in button |
| `OIDC_AUTO_CREATE` | – | – | role given to unknown users with a verified email (single-tenant servers); unset refuses them |
| `PASSWORD_LOGIN` | – | `true` | `false` turns password sign-in off (needs `OIDC_ISSUER`) |
| `SECRET_KEY` | – | – | 32 characters or more (`openssl rand -base64 32`); lets people turn on a [second step](sign-in.md#the-second-step); never printed |
| `METRICS` | – | `false` | `true` serves Prometheus metrics at `GET /metrics` ([Monitoring](#monitoring)) |
| `METRICS_TOKEN` | – | – | bearer token the scraper must send to `/metrics` |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | – | – | OpenTelemetry collector (OTLP/HTTP); traces go to `<url>/v1/traces` ([Monitoring](#monitoring)) |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | – | – | full traces URL; wins over the endpoint |
| `OTEL_EXPORTER_OTLP_HEADERS` | – | – | `key=value,key=value` sent to the collector (e.g. an API key); never printed |
| `OTEL_SERVICE_NAME` | – | the app name | `service.name` of the spans |
| `BACKUP_DIR` | – | – | turns on scheduled backups into this directory (a mounted volume) |
| `BACKUP_SCHEDULE` | – | `0 2 * * *` | when backups run: cron, UTC |
| `BACKUP_KEEP` | – | `7` | newest scheduled backups kept; older ones are removed |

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
  With every role the admin also hears every notice; `--roles a,b` gives `admin` and these alone.

```bash
docker compose up -d --build
docker compose exec specdesk node /opt/specdesk/bin/specdesk.js admin init /app --email you@example.com
```

## Setting up by commands

What an admin decides on a screen can be decided by a script too. Each command takes `--pglite <path>` or
`DATABASE_URL`; `--user` is the email of the admin who decides, for the history, and `--tenant <id>` the organisation
where that admin has several.

| Screen | Command |
| --- | --- |
| People | `admin invite`, `create-user`, `add-member` |
| Organisation | `admin organisation name='Acme Ltd' 'address=Main St 1\nParis' --logo logo.png --user <admin>` |
| Automatic emails | `admin emails <app-dir> on booking.confirm --user <admin> --apply` |
| Personal data, keeping times | `admin keeping <app-dir> on ticket --user <admin> --apply` |
| People, rules for signing in | `admin sign-in <app-dir> --second-step everybody --new-device-mail on --user <admin>` |
| Organisation, everything as a file | `admin take-out` |
| Integrations | `admin integration add` |

Without `on` or `off`, or without a change, each prints how things are. `on` without `--apply` shows what it would do: the text of
the email and how many would go at the next look, or the records that would go in the coming night. The commands read `SMTP_URL` and
`SECRET_KEY` as the server does, so run them with the same settings (`docker compose exec` has them).

Only on a screen: finding, taking out and erasing the data of a person, deactivating somebody, and what people set for
themselves. API keys and agents can do none of all this over the API or MCP.

A new app that sends its first email, into a folder:

```bash
export SMTP_URL=file:./mails MAIL_FROM=desk@example.com
specdesk admin init visits --email you@example.com --pglite .data/visits
specdesk db apply visits --pglite .data/visits
specdesk admin emails visits on visit.welcome --user you@example.com --apply --pglite .data/visits
specdesk data insert visits visit --values '{"name":"Eve","address":"eve@example.com"}' --user you@example.com --pglite .data/visits
specdesk serve visits --pglite .data/visits
```

## Installing the app

Over HTTPS (or on localhost) browsers offer to install the app: it gets an icon and a window of
its own, with the name, accent color and `theme.icon` of the spec. Nothing has to be set.

The browser keeps the app's own files (page, scripts, styles, logo), so the app opens without
waiting for a slow network and says so when the server cannot be reached. No records are kept unless the app allows
[reading offline](offline.md).

After an upgrade an open or installed app stays on its version until the user presses **Reload**
in the "A new version is ready" line, or closes the last tab. While replicas are replaced one by
one, a browser takes the new version only when all of its files come from it. A proxy must pass
the `x-specdesk-shell` header and must not cache `/`, `/sw.js` or `/_app-components/`.

## How many users one server takes

One `specdesk serve` process with PostgreSQL, 100 000 orders and as many suppliers. A person does
something every 5 seconds (lists, records, searches, a report, one save in six actions) and has a
list and a live stream open. Measured on 2026-12-23 on 4 CPUs (2.1 GHz) that the server, the
database and the test clients shared:

| At once | Requests/s | Half within | 95% within | Slowest | Failed |
| --- | --- | --- | --- | --- | --- |
| 10 people | 3 | 21 ms | 57 ms | 70 ms | 0 |
| 50 people | 19 | 19 ms | 63 ms | 253 ms | 0 |
| 200 people | 75 | 22 ms | 228 ms | 1.3 s | 0 |
| 50 clients without a pause | 194 | 264 ms | 382 ms | 0.8 s | 0 |

- The last row is the most this machine answers, about 190 requests a second. Counting the rows of
  a long list takes most of the time, in the database: give it more CPUs first.
- The slowest answers come when a save refreshes every open list at the same moment. The web app
  shows the first change at once and the next ones about every 4 seconds.
- The server process used less than 300 MB of memory.
- No save was lost or done twice. Two people saving the same record: the second is told (409).

To repeat it on your machine with an empty database (about 5 minutes):

```bash
DATABASE_URL=postgres://user:password@localhost:5432/empty_db node scripts/load.mjs
```

`LOAD_CLIENTS=50,400`, `LOAD_PAUSE` (milliseconds) and `LOAD_SECONDS` change the steps. The nightly
run of the repository reports the same table.

What live values cost is measured on their [own page](signals.md#how-much-it-takes).

### How quick single screens are

One person on the same machine, 100 000 tickets with 500 000 entries of history and as many customers
(measured on 2026-12-25; 95% of the requests were quicker than this):

| Screen | Time |
| --- | --- |
| A list, a board, a queue with two sorts | 21–29 ms |
| A report by category and month | 49 ms |
| Activity of one record, of all tickets | 7 ms, 9 ms |
| Search across the app | 40 ms |
| Keeping times: what would go | 145 ms |
| Personal data: who is in it (reads everything) | 0.3 s |

`BENCH_APP=helpdesk node scripts/bench.mjs` repeats it.

## Several processes

Any number of `specdesk serve` processes can share one PostgreSQL database behind a load
balancer; no sticky sessions are needed. Sessions, API keys, the sign-in failure limit, key
rate limits and the demo write limit live in the database, so every process sees the same
counts. Scheduled jobs and backups take a lease (one process runs each), the email and
webhook outbox leases its rows, and `serve --migrate` takes a lock, so processes started
together migrate one after another. Request metrics are per process.

`deploy/replicas/` is a working example: PostgreSQL, two replicas (`specdesk-a`,
`specdesk-b`) and [Caddy](https://caddyserver.com) spreading requests between them.

```bash
docker compose -f deploy/replicas/docker-compose.yml up -d --build --wait   # http://localhost:8090
docker compose -f deploy/replicas/docker-compose.yml exec specdesk-a \
  node /opt/specdesk/bin/specdesk.js admin init /app --email you@example.com
```

What to copy into your own setup:

- Every replica gets the same settings and app folder; attachments (`FILES_DIR`) and
  `BACKUP_DIR` must be shared volumes, or attachments go missing on the other replica.
- `TRUST_PROXY=1` (one proxy in front), so the sign-in limit counts the visitor's address.
- The server keeps an idle connection for 125 seconds. A proxy must close its own sooner (nginx and Caddy do), or a request now and then
  meets a closed one.
- The proxy checks `GET /api/v1/_health` and sends no traffic to a replica that does not
  answer; a replica answers only after its migration is done. Caddy's `lb_try_duration`
  retries a request on the other replica while one restarts.
- Scrape `/metrics` of each replica, not through the proxy: request counters are per
  process. The nightly `scripts/e2e-replicas.sh` runs this example end to end, with
  `deploy/e2e/replicas.yml` adding a mock OIDC provider and a backup every minute.

## Monitoring

With `METRICS=true` the server answers `GET /metrics` (beside `/api/v1`, not under it) in
the Prometheus text format. Set `METRICS_TOKEN` and give the scraper the same value as a
bearer token, or keep the port private.

| Metric | Kind | Labels |
| --- | --- | --- |
| `specdesk_http_requests_total` | counter | `method`, `route` (the template, e.g. `/api/v1/:object`), `status` |
| `specdesk_http_request_duration_seconds` | histogram | same as above; buckets 5 ms … 10 s |
| `specdesk_db_pool_connections` | gauge | `state`: `total`, `idle`, `waiting` (PostgreSQL only) |
| `specdesk_job_runs_total` | counter | `job` (`sd:backup` for scheduled backups), `status` |
| `specdesk_outbox_messages` | gauge | `channel`: `email`, `webhook`; `status`: `queued`, `sent`, `failed` |
| `specdesk_process_resident_memory_bytes`, `specdesk_process_uptime_seconds` | gauge | – |

Request counts are per process (scrape each one); job and outbox numbers come from the
database and are the same from every process. Every response carries an `x-request-id`
header, and the JSON log line of the request has it as `reqId`; a proxy's own
`x-request-id` (letters, digits, `._:-`, up to 64) is kept, so one id follows a request
through both logs.

### Tracing

With `OTEL_EXPORTER_OTLP_ENDPOINT` (e.g. `http://otel-collector:4318`) every request becomes
a server span named by its route (`GET /api/v1/:object`) with a client span for each
database statement inside it (`db.statement` holds the SQL text with `$1` placeholders,
never the values). Spans are sent every 2 seconds as OTLP/HTTP JSON, which the
OpenTelemetry Collector, Jaeger, Grafana Tempo and most tracing services accept. A caller's
W3C `traceparent` header is continued, and the span carries the request id
(`specdesk.request_id`). When the collector is down spans are dropped and the server log says
so; requests are not slowed by it.

Background work is traced too. Each scheduled job run is a root span `job <name>` (one per
tenant for app jobs, with `specdesk.job` and `specdesk.tenant_id`; `job sd:backup` for
scheduled backups), and each outbox delivery is a span `send email` or `send webhook`
(`specdesk.outbox.id`, `specdesk.outbox.attempt`). Their database statements are inside, and a
failed run or delivery is marked as an error with its first line. An outgoing webhook carries
the send span's `traceparent`, so the receiver can continue the trace.

A nightly test (`scripts/e2e-services.sh`, settings in `deploy/e2e/`) runs the compose example
with Prometheus 3 scraping `/metrics` with `METRICS_TOKEN` and Jaeger receiving the traces,
a minutely backup's job span included.

## When things break

A save is there with everything that belongs to it, or not at all: also when the connection is lost, the
server is killed or a disk is full in the middle of it. The same holds for an import, `db apply` and a
backup; run them again. The nightly tests cut, kill and fill for real (`scripts/breaks.mjs`).

| What happens | What people see | `GET /api/v1/_health` | What to do |
| --- | --- | --- | --- |
| The database does not answer | "The server cannot be reached", 503 `AP503`; drafts stay on the device | 503, `status: down`, `database: unreachable` | Start the database; the server goes on by itself |
| A query takes longer than `QUERY_TIMEOUT` | "This took too long", 504 `AP504`; nothing is saved | as before | A filter or an index; else raise the limit |
| Somebody asks for much and does not read it | 429 `AP009` for that person from 32 MB of unread answers on (an organisation: 128 MB) | as before | Read them, or ask for less at once |
| Two programs open one PGlite folder | The second one says who has it and ends | as before | Stop the first, or use PostgreSQL |
| The disk of the database is full | They can read; saves answer 507 `AP507` | 200, `status: limited`, `database: no room` | Make room; the next save works, health follows in a few seconds |
| The disk of the files is full, or `FILES_DIR` cannot be written | Records are saved, files are not (`AP507`) | 200, `status: limited`, `files: no room` or `not writable` | Make room or mend the rights |

- On a disk without a single byte left PostgreSQL sometimes lets nobody new in, not even to read. That is `503`,
  `status: down`, `database: no room`; connections that are open go on.
- `files: no room` comes when less is free than the largest file the app takes. `database: no room` is
  known only after a save met it. Let your monitoring read `status`, not only the 200: `limited` stays 200
  so that a proxy does not take the app away from people who can still read.
- The log has each of them with its cause (`"level":50`), and the `status` label of
  `specdesk_http_requests_total` counts them.
- A connection that has an answer and takes nothing of it for a minute is ended, also a download that was paused. A
  proxy in front reads for its clients, so its own limits hold for them.
- When the connection is lost while the database confirms a save, nobody can tell whether it was kept;
  the message says so. A changed record cannot be saved twice (its version differs); look for a new one
  before you send it again.
- A file whose record was never saved is noted in `_pending/` of the file folder and removed by the
  hourly job `sd:files` after an hour, also when a server ended in between. Several apps, and several
  databases, can share the folder: a file goes only when no app of its own database has it.

## Demo mode

`specdesk serve <app-dir> --demo` runs a public demo: an in-memory database filled with
sample records, one demo user per role (`POST /api/v1/_demo/login {"role": "buyer"}`
signs in without a password; `GET /api/v1/_demo` lists the roles and the next reset),
and a fresh copy every `DEMO_RESET_MINUTES`. The studio, API keys, outgoing email and
scheduled jobs are off; writes are limited to 60 per address and minute (429 `AP004`)
and uploads to 1 MB (`AP006`). Nothing a visitor does survives a reset or a restart.

## Backup, restore and upgrades

- **Backup:** `specdesk admin backup <app-dir> --out app.sdbackup` writes one gzip file of
  JSON lines: the platform tables, the app's tables (one consistent snapshot) and the
  attachment files (`--files` or `FILES_DIR`), small versions of pictures too. The format is the same for PostgreSQL and
  PGlite, so a backup moves between them. `pg_dump` still works for whole-database copies.
- **Scheduled backups:** with `BACKUP_DIR` set, `specdesk serve` writes the same file
  on `BACKUP_SCHEDULE` (default 02:00 UTC daily) as `<app>-YYYYMMDD-HHMMSS.sdbackup`, keeps
  the newest `BACKUP_KEEP` (default 7) and removes older ones of that app; other files in the
  directory are left alone. With several serve processes one writes each backup (the job
  lease of [scheduled jobs](reference-cli.md#jobs)). A backup is written as `.partial` and
  renamed when complete; a failed one is retried once and logged in `sd_core.job_runs`
  (name `sd:backup`). `specdesk admin backups` lists the files with their app and time.
  Mount the directory on another disk or copy it off the machine; a backup on the database's
  own disk does not survive losing that disk.
- **Restore:** `specdesk admin restore <app-dir> app.sdbackup` into an empty database:
  it migrates to the current spec, then inserts the rows (columns the spec dropped are
  listed and skipped) in one transaction, then the files. The rows go through temporary files in the
  system's temporary folder (`TMPDIR`), about as large as the unpacked backup, and are deleted at the
  end; 400 000 rows need about 200 MB of memory. A database with tenants is refused (BK004).
- **Upgrades:** see [Upgrading](#upgrading) below.

```bash
docker compose exec specdesk node /opt/specdesk/bin/specdesk.js admin backup /app --out /data/app.sdbackup
```

### Was the history changed?

`specdesk db verify` (with `--pglite <path>` or `DATABASE_URL`) tells whether somebody changed the history
of records in the database itself; run it after a restore. It only reads, and exits with 1 when something
does not fit. The server looks by itself every night at 02:41 on the clock of the app, and tells the admins. See [Activity timeline](timeline.md#when-somebody-changes-it-in-the-database).

### Names nobody has

An object or a field that got another name before 0.3.0 left its history, comments and settings under the old one. `specdesk db apply`
gives them back while the spec still says `renamed_from`, and otherwise tells. `specdesk db names <app-dir>` lists what stands under
names the spec does not have, with the object that has those records now:

```text
! hall: 12 rows of history, comments and settings, of records of venue; specdesk db names app --give hall=venue gives them back
! venue.size: 3 entries of the history, of no field of today
```

`--give hall=venue` and `--give venue.size=seats` move them, both at once if you like. Of an object or a field that you removed it is
right that they stand there.

### Taking an organisation out

`specdesk admin take-out <app-dir> --out acme.zip [--tenant <id>]` writes everything of one
organisation into one file, from one moment, while the server runs (PostgreSQL). Its `README.txt`
says what is in it:

| In the file | What |
| --- | --- |
| `spec/` | the app: objects, views, hooks, components, pictures, and the packages it uses |
| `records/<object>.csv`, `records/<object>.<table>.csv` | the records for people and other programs, hidden fields too, without deleted ones |
| `comments.csv` | the comments with their author |
| `files/<object>/<file id>/<name>` | the attachments; `missing.txt` names those the store does not have; without the small versions of pictures, which are made again |
| `data.sdbackup` | every row as stored, with deleted records, history, the numbers of names and the people |

Unpacked, the folder builds the same app with the same records in an empty database:

```sh
unzip acme.zip -d acme && cd acme
specdesk admin restore spec . --pglite ../data/acme      # or DATABASE_URL, and --files <dir>
specdesk admin set-password ann@acme.test --pglite ../data/acme
specdesk serve spec --pglite ../data/acme
```

An admin gets the same file without the operator: **Organisation** → **Take everything out**. The
server makes it in the background and keeps it for two days in the file store (`FILES_DIR`). Only the
admin who asked can fetch it, after typing the password, and the code of the second step when there
is one; somebody who signs in with a provider must have signed in within the last ten minutes. The
other admins get a notification, and the audit log notes who asked for and fetched it. One is made
at a time per organisation; the files are in no backup. With PGlite, which has one connection,
other requests wait while it is made. API keys cannot ask for it.

Left out, to be set up again: passwords, second steps, sessions, API keys, calendar addresses, waiting
emails, report emails, and the [keeping times](people.md#keeping-times) and
[automatic emails](email.md#emails-that-go-by-themselves) that were on. People who left are
in it when a record, comment or the history still names them. The file holds personal data: keep it
safe and delete it when it has done its work. A package is copied with the app; what the code
imports from `node_modules` is not.

## Upgrading

The platform tables carry a version in `sd_core.meta` (the list is in `CHANGELOG.md`). A newer
specdesk upgrades an older database; an older specdesk refuses a newer database (`PL010`) and
changes nothing. The way back is then a backup made by the older release. Versions with the same platform schema, such as 0.3.0 and
0.3.1, run on each other's database.

Upgrading from 0.1.0 is checked before each release: the 0.1.0 compose example, with data,
started again by the new release's quick start keeps its data and sign-ins
(`scripts/e2e-release.sh`). Each image carries its bill of materials (production
dependencies, CycloneDX) at `/opt/specdesk/sbom.cdx.json`.

1. Check what would change, with the new release and the app folder:
   `specdesk upgrade <app-dir> --check` (`--pglite <path>` or `DATABASE_URL`). It prints the
   platform schema found and the current one, the app migrations still to apply and how many are
   destructive, and changes nothing. Exit code 0 means up to date, 1 means changes are pending.
2. Take a backup: `specdesk admin backup <app-dir> --out <file>` (or copy the newest file from
   `BACKUP_DIR`).
3. Apply: `specdesk db apply <app-dir>`, or start with `serve --migrate`. Platform tables and
   app tables change in one transaction; a refused or failing change applies nothing. With
   several processes, one takes the migration lock and the others wait. When the platform schema
   changes, stop every process of the old release first: one that still runs writes in the old form, and
   from schema 34 on its entries are reported as put into the [history](timeline.md) by hand.

The same command makes the search indexes when PostgreSQL has the `pg_trgm` extension (part of the
official images) and lists them as `search index: …`. The database user needs `CREATE` on the
database for it; if the extension cannot be added, the output says so and search works without it,
reading every row. An index costs a little on each write (about 0.03 ms per record).

**When something goes wrong after an upgrade:** stop the new release, make an empty database, restore
the backup of step 2 with the old release and start it again. What was entered after the upgrade is
only in the new database. The old release refuses the upgraded database (`PL010`) and leaves it as it is.

A database of the Phase 8 build (platform schema 1) and one of 0.2.0 with its backup are kept as test
fixtures. Every test run upgrades them, on PGlite and nightly on PostgreSQL, and compares each value of
each row before and after. `scripts/release-fixture.mjs` writes such a fixture with any built release.
