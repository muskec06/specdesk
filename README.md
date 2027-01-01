# specdesk

**Spec in, desk out.** A spec-first platform for business applications: describe
objects, permissions, views and workflows in plain data files, and get a database,
an API and a polished web UI — built so that AI coding agents can create and change
apps quickly, cheaply and correctly.

> Status: early; 0.3.0 is the first release meant for others. The apps in `examples/` run end to end; the spec
> language may still change between versions ([CHANGELOG.md](CHANGELOG.md)).

**Start:** [install](docs/site/install.md), then [your first app](docs/site/first-app.md).
**Something missing or wrong?** [Tell us](https://github.com/muskec06/specdesk/issues/new/choose) what you wanted to do: that decides what comes next.
A security problem: [SECURITY.md](SECURITY.md).

## Why

- Metadata-driven frameworks are productive, but their auto-generated UIs are limiting.
- Visual low-code builders have good UIs, but keep definitions in a database, away from git and agents.
- specdesk keeps the whole app as validated files, gives compiler-style feedback
  (`file:line code message`), and can render any screen as text so it can be tested without a browser.

## Pieces

| Package | Role |
| --- | --- |
| `packages/spec` | Spec language, loader, validator |
| `packages/core` | Schema diff and migration, CRUD, hooks, workflow, reports, Excel and CSV files |
| `packages/server` | REST/OpenAPI, auth, permissions, audit |
| `packages/ui` | App shell, studio and every view (list, form, kanban, calendar, Gantt, tree, reports, prints) |
| `packages/cli` | `specdesk check`, `explain`, `render --text`, `scaffold`, `serve`, `mcp` |
| `examples/purchasing` | Reference app |
| `examples/training` | Small app: sessions with seats, shown as cards |
| `examples/workshop` | Small app: machines with live speed and temperature, and a component of its own |
| `examples/quotes` | Small app: records in several currencies |

## License

AGPL-3.0-or-later. Copyright (C) 2026 Mustafa Keceli. Commercial licensing is
available; see [NOTICE.md](NOTICE.md).

## Development

Requires Node 22 and pnpm 10 (`corepack enable` picks the pinned version).

```bash
pnpm install          # install workspace dependencies
pnpm check            # type-check (tsc -b), lint (eslint), format check (prettier)
pnpm test             # run unit tests (vitest)
pnpm test:changed     # only those that your changes since origin/main can touch (--since <ref>, --list)
pnpm format           # apply prettier formatting
pnpm specdesk check <app-dir>        # validate an app spec (--json, --all)
pnpm specdesk explain [<code>]       # explain a diagnostic code, e.g. SD030
pnpm specdesk schema                 # one-page summary of the spec language
pnpm specdesk db plan <app-dir> --pglite .data/dev    # show schema changes (or DATABASE_URL)
pnpm specdesk db apply <app-dir> --pglite .data/dev   # apply them (--allow-destructive for drops)
pnpm specdesk serve <app-dir> --pglite .data/dev      # API on :3000/api/v1 and the built UI on :3000/ (--migrate, --port, --api-only)
pnpm specdesk openapi <app-dir>       # OpenAPI 3.1 document of that API
pnpm specdesk admin                  # create tenants, users, members and API keys
pnpm specdesk render --text <app-dir> /<object>   # print a screen as text (sample data)
pnpm smoke:ui                          # browser smoke test of the built UI (screenshots in smoke-out/)
pnpm --filter @specdesk/ui build:app   # build the web UI that serve hosts
pnpm --filter @specdesk/ui exec vite   # UI dev server (proxies /api to :3000; /gallery.html shows components)
pnpm docs:build                        # docs site from docs/site into docs-dist/ (links checked, search.json, llms-full.txt)
UPDATE_GOLDEN=1 pnpm test reference    # regenerate docs/site/reference-*.md from the sources
python3 scripts/progress.py   # step progress and test count
```

Packages live under `packages/` (`spec`, `core`, `server`, `ui`, `cli`) and are built with
TypeScript project references (`tsc -b`) into each package's `dist/`.

### Try the reference app

```bash
pnpm specdesk check examples/purchasing
pnpm specdesk db apply examples/purchasing --pglite .data/dev
```

`examples/purchasing/src/seed.ts` fills a tenant with deterministic sample data
(`seed(recordService, ctx, { seed: 42 })`); `scenario.test.ts` walks a request
through to a received order.

### Run in Docker

```bash
docker compose up -d --build     # PostgreSQL + the purchasing app on http://localhost:8080
docker compose exec specdesk node /opt/specdesk/bin/specdesk.js admin init /app --email you@example.com
```

The image serves the app directory at `/app` (mount it or copy it in a derived image),
applies schema changes on start (`--migrate`), keeps attachments in `/data/files` and
answers `GET /api/v1/_health`. Settings, logs and shutdown: [docs/site/deploy.md](docs/site/deploy.md).
`scripts/docker-check.sh` is the CI check of the image.
