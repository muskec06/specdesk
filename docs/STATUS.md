# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-9/06b
**Report counter:** 8 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-15-faz-9-ara-2.md](reports/2026-12-15-faz-9-ara-2.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | done |
| 4 | View language (kanban, master-detail, dashboard, custom page) | done |
| 5 | Business logic (hooks, workflow, computed fields) | done |
| 6 | Agent tooling (MCP, scaffold, eval) | done |
| 7 | Low-code studio | done |
| 8 | Reports, print, files, i18n | done |
| 9 | Productization (Docker, docs, demo, packages) | active |

## Phase 9 — Productization (Docker, docs, demo, packages)

| Step | Status | Commit |
| --- | --- | --- |
| [01-docker-image](steps/faz-9/01-docker-image.md) | done | 74967a9 |
| [02-production-config](steps/faz-9/02-production-config.md) | done | 1f8b5c1 |
| [03-backup-and-upgrade](steps/faz-9/03-backup-and-upgrade.md) | done | 713b291 |
| [04a-docs-site](steps/faz-9/04a-docs-site.md) | done | b6eef02 |
| [04b-docs-reference](steps/faz-9/04b-docs-reference.md) | done | 0fea1d5 |
| [05a-demo-mode](steps/faz-9/05a-demo-mode.md) | done | 1334f48 |
| [05b-demo-ui-and-recipe](steps/faz-9/05b-demo-ui-and-recipe.md) | done | cb53c19 |
| [06a-app-packages](steps/faz-9/06a-app-packages.md) | done | 5a3f7b2 |
| [06b-package-cli](steps/faz-9/06b-package-cli.md) | pending | |
| [06c-standard-packages](steps/faz-9/06c-standard-packages.md) | pending | |
| [07-performance](steps/faz-9/07-performance.md) | pending | |
| [08-phase-9-e2e](steps/faz-9/08-phase-9-e2e.md) | pending | |
| [09-release-and-hosting](steps/faz-9/09-release-and-hosting.md) | pending | |

## Latest handoff notes

### 06a-app-packages — done (5a3f7b2)
- What's there: spec/src/packages.ts (resolvePackages, readManifest, satisfies, parseUse, manifestSchema), fs.ts appPackages + package files in loadSpecDir, load.ts extend (applyExtensions), ObjectDef.package, AppDef.use; core loadHooks reads package hooks
- For the next step: fixture packages/cli/fixtures/package-app (contacts package, extend, views); docs/site/packages.md
- Run: npx vitest run packages/spec/src/packages.test.ts packages/cli/src/package.test.ts
- Decision: D-125 (package format and lookup; PK001-PK007)
- Open: studio unaware of package objects; package assets/ not served; llms.txt at 4050/4096 bytes

### 05b-demo-ui-and-recipe — done (cb53c19)
- What's there: ui source.demo/demoLogin (DemoInfo), login.tsx role buttons (roleLabel), shell.tsx DemoBanner; deploy/demo/docker-compose.yml (+ https profile, Caddy); docs/site/demo.md
- For the next step: scripts/demo-check.sh (CI docker job); ui-smoke covers demo sign-in (11-demo.png)
- Run: scripts/demo-check.sh (needs specdesk:dev image)
- Decision: D-124 (demo recipe; 1 GB memory cap, 512 MB was OOM-killed at start)
- Open: HTTPS profile not run in CI (needs a public domain)

### 05a-demo-mode — done (1334f48)
- Has: cli/src/demo.ts (seedDemo, serveDemo; Serving.reset), serve --demo; server/src/demo.ts (demoRoutes: GET /_demo, POST /_demo/login; WriteLimiter; DemoOptions), AP004-006, fileRoutes maxUpload, authRoutes noKeys; step 05 split into 05a/05b
- Next step uses: GET /api/v1/_demo → {roles, resets_at}; POST /api/v1/_demo/login {role} → same body as /_auth/login (sets the cookie)
- Run: npx vitest run packages/cli/src/demo.test.ts packages/server/src/demo.test.ts
- Decision: D-123.
- Open: /_demo routes are not in the OpenAPI document; demo users have no passwords, so the normal login form cannot sign them in.

## Tried and dropped
- (none)
