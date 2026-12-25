# Install

specdesk runs on Node 22 with PostgreSQL. For trying it out, the built-in PGlite
database (PostgreSQL compiled to WebAssembly) needs no server at all.

## With Docker

The repository's `docker-compose.yml` starts PostgreSQL and the example purchasing app:

```bash
git clone <repository-url> specdesk && cd specdesk
docker compose up -d --build
docker compose exec specdesk node /opt/specdesk/bin/specdesk.js admin init /app --email you@example.com
```

`admin init` prints a generated password once. Open <http://localhost:8080> and sign in.

To serve your own app, mount its folder at `/app` instead of `examples/purchasing`
and set `DATABASE_URL`. The [deployment guide](deploy.md#settings) lists every setting.

## From source

You need Node 22 and pnpm 10 (`corepack enable` installs the pinned version).

```bash
git clone <repository-url> specdesk && cd specdesk
pnpm install
pnpm build
pnpm --filter @specdesk/ui build:app
pnpm specdesk --version
```

`pnpm specdesk` works in the folder of the clone; from another folder write
`pnpm -s -C <clone> specdesk <command>` with full paths to your app.
In this guide `specdesk <command>` means `pnpm specdesk <command>` when you work from
source. Try the example app on PGlite:

```bash
pnpm specdesk check examples/purchasing
pnpm specdesk admin init examples/purchasing --email you@example.com --pglite .data/demo
pnpm specdesk serve examples/purchasing --pglite .data/demo --migrate
```

The server prints its address (port 3000 by default); the UI is at `/` and the API at
`/api/v1`. Continue with [your first app](first-app.md).
