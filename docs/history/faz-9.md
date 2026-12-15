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

### 03-backup-and-upgrade — done (713b291)
- Has: core/src/backup (backupDb, restoreDb, readBackupHeader, BACKUP_CODES BK001-005); platform/schema.ts (PLATFORM_SCHEMA_VERSION=2, sd_core.meta, checkPlatformSchema, NewerDatabaseError PL010); FileStore.list(); admin backup/restore; fixture packages/core/fixtures/platform-v1.sql
- Next step uses: docs/deploy.md (settings, operations, backup) as source for the docs site
- Run: npx vitest run packages/core/src/backup ; scripts/docker-check.sh
- Decision: D-120 (own JSON-lines format, restore only into an empty database).
- Open: backups hold all rows in memory (fine for small apps; stream per table later); self-referencing rows in one table restore in dump order.

### 04a-docs-site — done (b6eef02)
- Has: packages/docs (buildSite, readPages, checkLinks, renderMarkdown, slug, DOCS_CODES DC001-004; main.ts), docs/site/{index,install,first-app,concepts,deploy}.md + nav.yaml; `pnpm docs:build` → docs-dist/; CI artifact docs-site
- Next step uses: buildSite(src, out) over a folder of pages; generated pages can be written to a temp folder with nav.yaml; cli depends on @specdesk/docs (not the other way)
- Run: pnpm docs:build
- Decision: D-121 (own builder over marked; markdown copies for agents).
- Open: docs/deploy.md moved to docs/site/deploy.md; repository URL placeholder in install.md until 9/09.

### 04b-docs-reference — done (0fea1d5)
- Has: cli/src/reference.ts (referencePages: spec, codes, cli, mcp, api, hooks) + reference.test.ts (golden); docs/site/reference-*.md; docs builder: nav groups, searchIndex → search.json, llmsFull → llms-full.txt; exported USAGE, I18N_USAGE, JOBS_USAGE, PRINT_USAGE
- Next step uses: pnpm docs:build output (docs-dist/) for the demo's help links; the example app and docker-compose for the live demo
- Run: UPDATE_GOLDEN=1 npx vitest run packages/cli/src/reference.test.ts ; pnpm docs:build
- Decision: D-122 (generated pages committed, golden test).
- Open: /_health is not in the OpenAPI document; the site has no search box yet (search.json only).

### 05a-demo-mode — done (1334f48)
- Has: cli/src/demo.ts (seedDemo, serveDemo; Serving.reset), serve --demo; server/src/demo.ts (demoRoutes: GET /_demo, POST /_demo/login; WriteLimiter; DemoOptions), AP004-006, fileRoutes maxUpload, authRoutes noKeys; step 05 split into 05a/05b
- Next step uses: GET /api/v1/_demo → {roles, resets_at}; POST /api/v1/_demo/login {role} → same body as /_auth/login (sets the cookie)
- Run: npx vitest run packages/cli/src/demo.test.ts packages/server/src/demo.test.ts
- Decision: D-123.
- Open: /_demo routes are not in the OpenAPI document; demo users have no passwords, so the normal login form cannot sign them in.

### 05b-demo-ui-and-recipe — done (cb53c19)
- What's there: ui source.demo/demoLogin (DemoInfo), login.tsx role buttons (roleLabel), shell.tsx DemoBanner; deploy/demo/docker-compose.yml (+ https profile, Caddy); docs/site/demo.md
- For the next step: scripts/demo-check.sh (CI docker job); ui-smoke covers demo sign-in (11-demo.png)
- Run: scripts/demo-check.sh (needs specdesk:dev image)
- Decision: D-124 (demo recipe; 1 GB memory cap, 512 MB was OOM-killed at start)
- Open: HTTPS profile not run in CI (needs a public domain)

### 06a-app-packages — done (5a3f7b2)
- What's there: spec/src/packages.ts (resolvePackages, readManifest, satisfies, parseUse, manifestSchema), fs.ts appPackages + package files in loadSpecDir, load.ts extend (applyExtensions), ObjectDef.package, AppDef.use; core loadHooks reads package hooks
- For the next step: fixture packages/cli/fixtures/package-app (contacts package, extend, views); docs/site/packages.md
- Run: npx vitest run packages/spec/src/packages.test.ts packages/cli/src/package.test.ts
- Decision: D-125 (package format and lookup; PK001-PK007)
- Open: studio unaware of package objects; package assets/ not served; llms.txt at 4050/4096 bytes

### 06b-package-cli — done (4419e6d)
- What's there: cli/src/package.ts (packageCommand new|check, addCommand, PACKAGE_USAGE); spec loadPackageDir; MCP add_package; eval add-package (apps/crm-start); harness copies packages/
- For the next step: resolvePackages/locate in spec/src/packages.ts is where SPECDESK_PACKAGES and packages-apps/ go
- Run: npx vitest run packages/cli/src/package.test.ts packages/evals
- Decision: D-126; step 06 split again: 06c standard packages
- Open: llms.txt 4086/4096 bytes, MCP tools/list 4886/4900 bytes; studio unaware of package objects

### 06c-standard-packages — done (286dc02)
- What's there: packages-apps/contacts (contact, normalize_email hook); spec packageRoots/bundledPackages (SPECDESK_PACKAGES, then packages-apps/); Dockerfile copies packages-apps; purchasing objects/contact.yaml (extend: supplier link, permissions), supplier form related contacts, menu
- For the next step: example now 5 objects (sample data shifted; goldens updated); docker-check expects 5 objects
- Run: scripts/docker-check.sh && scripts/demo-check.sh (after docker build)
- Decision: D-127 (contacts added rather than moving item: studio cannot edit extend files yet)
- Open: studio object editor does not support extend files or package objects; package assets/ not served

### 07-performance — done (4901581)
- What exists: core `data/seed.ts` (seedBulk), `makeFiller` in sample.ts; CLI `data seed <dir> <object> --count n --user e`; `scripts/bench.mjs` (nightly `bench` job, PG 17, writes bench-out/bench.md); `scripts/bundle-size.mjs` (CI test job).
- Results, 100k orders: list 36/41 ms p50/p95, page 100 55/58, search 60/76, report 67/73, form 5/6; FCP 156 ms, rows shown 238 ms. All targets met. Bundle 256.6/257.5 KB.
- Fixes: list count runs as a parallel query (was count(*) OVER (), 147 ms); report totals run in parallel; seeder runs ANALYZE (stale stats caused disk sorts).
- Run: `DATABASE_URL=postgres://... node scripts/bench.mjs`
- Decision: D-128.
- Open: no index for the default sort (created_at) yet; fine at 100k. A bulk `data import` does not run ANALYZE.

### 08c-phase-9-e2e — done (fd5efae)
- What exists: scripts/e2e-check.sh + scripts/e2e-ui.mjs (nightly job `e2e`, screenshots in e2e-out/); packages/cli/src/tutorial.test.ts runs docs/site/first-app.md block by block.
- Nightly run 49561738256 green: e2e, ui-smoke, bench (GitHub runner: list p95 23 ms, report 50 ms, FCP 120 ms), postgres.
- Fixed: `--pglite a/b` creates missing parent folders (the tutorial's `.data/library` failed).
- Note: the sign-in card has a heading; browser scripts wait for the sign-in button to go.
- Run: `scripts/e2e-check.sh` (needs Docker and the specdesk:dev image).
- Decision: D-131.

### 08b-second-reference-app — done (729bb99)
- What exists: examples/inventory (warehouse, item, stock_move with lines + workflow + hook, 2 reports, dashboard, contacts package); packages/cli/src/inventory.test.ts (check, 4 goldens in fixtures/render-inventory, db test); agent-cli accepts a task file (packages/evals/builds/inventory.yaml).
- Build: 32 calls, 7 tool errors, 22.3k tokens, 104 s; log and gap list in examples/inventory/README.md.
- Fixed: new form shows the workflow's initial state; hook_write no longer prints ExperimentalWarning.
- Next phase (from the gap list): reports over child rows and signed measures; links by title/unique field in data tools; transition without version; report views in the menu; exclusive min.
- Decision: D-130.

### 08a-agent-eval-rerun — done (846fee2)
- What exists: `agent-cli brief <wd>` and `score --round n`; results packages/evals/results/2026-12-15-sonnet-subagent.jsonl + README table.
- Result: 12 tasks x 3, 36/36 pass, 307 calls, 39 tool errors, median 7.8k tokens (max 10.7k).
- Fixes: spec_write names dropped keys (studio-extend lost the overview page 2/3); spec_patch "did you mean 'views.list.columns.-'"; SD010 synonyms target->to.
- Run: subagent prompt in README; tokens = transcript context growth + output.
- Decision: D-129. Report: reports/2026-12-15-faz-9-ara-3.md.
- Open: OpenRouter models untested; the guide's token share now counts (~1k).

### 09-release-and-hosting — done (a8ff664)
- What exists: version 0.1.0 in all packages; CHANGELOG.md; .github/workflows/release.yml (on tag v*: check, test, docs site, GitHub release with the CHANGELOG section; GHCR push only if repo variable PUBLISH_IMAGE=true); roadmap proposal in PROJECT.md §5; docs/steps/faz-10/01..06 (proposed).
- Not done (needs the user): license confirmation, image/npm publishing, docs and demo hosting, OpenRouter baseline (D-132). No tag pushed; nothing published.
- Next step uses: examples/inventory/README.md gap list; packages/evals/builds/inventory.yaml.
- Run: `git tag v0.1.0 && git push origin v0.1.0` makes the release once the user agrees.
- Open: tests leave temp folders under /tmp (about 2000 after a day of runs filled the disk); clean up in tests or the runner.

## Phase 9 table

| Step | Status | Commit |
| --- | --- | --- |
| [01-docker-image](../steps/faz-9/01-docker-image.md) | done | 74967a9 |
| [02-production-config](../steps/faz-9/02-production-config.md) | done | 1f8b5c1 |
| [03-backup-and-upgrade](../steps/faz-9/03-backup-and-upgrade.md) | done | 713b291 |
| [04a-docs-site](../steps/faz-9/04a-docs-site.md) | done | b6eef02 |
| [04b-docs-reference](../steps/faz-9/04b-docs-reference.md) | done | 0fea1d5 |
| [05a-demo-mode](../steps/faz-9/05a-demo-mode.md) | done | 1334f48 |
| [05b-demo-ui-and-recipe](../steps/faz-9/05b-demo-ui-and-recipe.md) | done | cb53c19 |
| [06a-app-packages](../steps/faz-9/06a-app-packages.md) | done | 5a3f7b2 |
| [06b-package-cli](../steps/faz-9/06b-package-cli.md) | done | 4419e6d |
| [06c-standard-packages](../steps/faz-9/06c-standard-packages.md) | done | 286dc02 |
| [07-performance](../steps/faz-9/07-performance.md) | done | 4901581 |
| [08a-agent-eval-rerun](../steps/faz-9/08a-agent-eval-rerun.md) | done | 846fee2 |
| [08b-second-reference-app](../steps/faz-9/08b-second-reference-app.md) | done | 729bb99 |
| [08c-phase-9-e2e](../steps/faz-9/08c-phase-9-e2e.md) | done | fd5efae |
| [09-release-and-hosting](../steps/faz-9/09-release-and-hosting.md) | done | a8ff664 |

### 09-release-and-hosting — done (a8ff664)
- What exists: version 0.1.0 in all packages; CHANGELOG.md; .github/workflows/release.yml (on tag v*: check, test, docs site, GitHub release with the CHANGELOG section; GHCR push only if repo variable PUBLISH_IMAGE=true); roadmap proposal in PROJECT.md §5; docs/steps/faz-10/01..06 (proposed).
- Not done (needs the user): license confirmation, image/npm publishing, docs and demo hosting, OpenRouter baseline (D-132). No tag pushed; nothing published.
- Next step uses: examples/inventory/README.md gap list; packages/evals/builds/inventory.yaml.
- Run: `git tag v0.1.0 && git push origin v0.1.0` makes the release once the user agrees.
- Open: tests leave temp folders under /tmp (about 2000 after a day of runs filled the disk); clean up in tests or the runner.
