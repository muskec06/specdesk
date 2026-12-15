# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-9/07
**Report counter:** 10 completed steps (interim report at 4; phase report at phase end)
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
| [06b-package-cli](steps/faz-9/06b-package-cli.md) | done | 4419e6d |
| [06c-standard-packages](steps/faz-9/06c-standard-packages.md) | done | 286dc02 |
| [07-performance](steps/faz-9/07-performance.md) | pending | |
| [08a-agent-eval-rerun](steps/faz-9/08a-agent-eval-rerun.md) | pending | |
| [08b-second-reference-app](steps/faz-9/08b-second-reference-app.md) | pending | |
| [08c-phase-9-e2e](steps/faz-9/08c-phase-9-e2e.md) | pending | |
| [09-release-and-hosting](steps/faz-9/09-release-and-hosting.md) | pending | |

## Latest handoff notes

### 06c-standard-packages — done (286dc02)
- What's there: packages-apps/contacts (contact, normalize_email hook); spec packageRoots/bundledPackages (SPECDESK_PACKAGES, then packages-apps/); Dockerfile copies packages-apps; purchasing objects/contact.yaml (extend: supplier link, permissions), supplier form related contacts, menu
- For the next step: example now 5 objects (sample data shifted; goldens updated); docker-check expects 5 objects
- Run: scripts/docker-check.sh && scripts/demo-check.sh (after docker build)
- Decision: D-127 (contacts added rather than moving item: studio cannot edit extend files yet)
- Open: studio object editor does not support extend files or package objects; package assets/ not served

### 06b-package-cli — done (4419e6d)
- What's there: cli/src/package.ts (packageCommand new|check, addCommand, PACKAGE_USAGE); spec loadPackageDir; MCP add_package; eval add-package (apps/crm-start); harness copies packages/
- For the next step: resolvePackages/locate in spec/src/packages.ts is where SPECDESK_PACKAGES and packages-apps/ go
- Run: npx vitest run packages/cli/src/package.test.ts packages/evals
- Decision: D-126; step 06 split again: 06c standard packages
- Open: llms.txt 4086/4096 bytes, MCP tools/list 4886/4900 bytes; studio unaware of package objects

### 06a-app-packages — done (5a3f7b2)
- What's there: spec/src/packages.ts (resolvePackages, readManifest, satisfies, parseUse, manifestSchema), fs.ts appPackages + package files in loadSpecDir, load.ts extend (applyExtensions), ObjectDef.package, AppDef.use; core loadHooks reads package hooks
- For the next step: fixture packages/cli/fixtures/package-app (contacts package, extend, views); docs/site/packages.md
- Run: npx vitest run packages/spec/src/packages.test.ts packages/cli/src/package.test.ts
- Decision: D-125 (package format and lookup; PK001-PK007)
- Open: studio unaware of package objects; package assets/ not served; llms.txt at 4050/4096 bytes

## Tried and dropped
- (none)
