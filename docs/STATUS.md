# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-15/01
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-19-faz-14-faz-sonu.md](reports/2026-12-19-faz-14-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14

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
| 9 | Productization (Docker, docs, demo, packages) | done |
| 10 | Spec language v2 | done |
| 11 | Integrations | done |
| 12 | UI flexibility | done |
| 13 | Production hardening | done |
| 14 | Release 0.2 | done |
| 15 | Collaboration | active |

## Phase 15 — Collaboration

| Step | Status | Commit |
| --- | --- | --- |
| [00-agents-read-real-data](steps/faz-15/00-agents-read-real-data.md) | done | c987e19 |
| [01a-comments-api](steps/faz-15/01a-comments-api.md) | pending | |
| [01b-comments-ui](steps/faz-15/01b-comments-ui.md) | pending | |
| [02-assignments](steps/faz-15/02-assignments.md) | pending | |
| [03-activity-timeline](steps/faz-15/03-activity-timeline.md) | pending | |
| [04-live-updates](steps/faz-15/04-live-updates.md) | pending | |
| [05-agent-proposals](steps/faz-15/05-agent-proposals.md) | pending | |
| [06-phase-15-close](steps/faz-15/06-phase-15-close.md) | pending | |

## Latest handoff notes

### faz-15/00-agents-read-real-data — done (c987e19)
- Has: cli mcp-data.ts dataCall refuses non-read ops without --pglite (message "data <op> is off on a real database"); test in mcp-data.test.ts; reference-mcp header; 15/05 rewritten as agent proposals
- Next step uses: core platform/schema.ts (PLATFORM_SCHEMA_VERSION 7 → 8), data/audit.ts, notify (inbox, outbox), server routes, ui record form
- Run: npx vitest run packages/cli/src/mcp-data.test.ts
- Decision: D-176 (user: agents never change real data unapproved; proposals in 15/05)
- Open: agents using API keys over HTTP can still write until 15/05 adds agent keys

### faz-14/06-phase-14-close — done (see log)
- Has: docs/reports/2026-12-19-faz-14-faz-sonu.md; docs/steps/faz-15/01..06; PROJECT.md roadmap Phase 15; D-175
- Next step uses: core platform/schema.ts (PLATFORM_SCHEMA_VERSION 7 → 8), data/audit.ts, notify (inbox, outbox), server routes, ui record form
- Run: pnpm test
- Decision: D-175 (Phase 15 = collaboration; alternatives listed in PROJECT.md)
- Open: release decisions (docs/RELEASE.md) still with the user

### faz-14/05-release-candidate — done (774682a)
- Has: .github/workflows/release.yml (build job = dry run on main/by hand and tag build; tag-only publish job), scripts/sbom.mjs (CycloneDX, in the image), scripts/e2e-release.sh (0.1.0 → 0.2.0 upgrade on fresh clones, quick start from nothing), docs/RELEASE.md (checklist, user decisions).
- Next step uses: docs/RELEASE.md decision table; release dry-run result in Actions.
- Run: scripts/e2e-release.sh (Docker; SPECDESK_BUILD_CA behind a proxy)
- Decision: D-174.
- Open: publishing waits for the user's answers (license, registry, npm, docs hosting, tag). CLI tarball is linux-x64 only (native bindings).

## Tried and dropped
- (none)
