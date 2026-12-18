# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-13/01 (after the user approves Phase 13)
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-18-faz-12-faz-sonu.md](reports/2026-12-18-faz-12-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12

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
| 13 | Production hardening | active |

## Phase 13 — Production hardening

| Step | Status | Commit |
| --- | --- | --- |
| [01-oidc-sign-in](steps/faz-13/01-oidc-sign-in.md) | pending | |
| [02-scheduled-backups](steps/faz-13/02-scheduled-backups.md) | pending | |
| [03-metrics-and-tracing](steps/faz-13/03-metrics-and-tracing.md) | pending | |
| [04-multi-process](steps/faz-13/04-multi-process.md) | pending | |
| [05-upgrade-path](steps/faz-13/05-upgrade-path.md) | pending | |
| [06-phase-13-e2e-and-plan](steps/faz-13/06-phase-13-e2e-and-plan.md) | pending | |

Open before 02: backup target (mounted directory, default, or an S3-compatible service).
OIDC is built and tested against a mock provider; the provider to document first is open.

## Latest handoff notes

### faz-12/06-phase-12-e2e-and-plan — done (11ffbf5)
- Has: evals task theme-layout (+ replay; results 2026-12-18-sonnet-subagent-theme.jsonl, 6/6); VW007 names the fix for settings beside a block kind; schema views compacted (2586, budget 2600); ui-visual CONTENT checks of the themed example; phase-end report
- Next step uses: docs/steps/faz-13/01-oidc-sign-in.md; login page (app/login.tsx), sessions (server auth)
- Run: node scripts/ui-visual.mjs; node packages/evals/dist/agent-cli.js prepare theme-layout <wd>
- Decision: D-157
- Open: Phase 13 needs the user's go-ahead and the backup target; nightly ui-visual and the Alpine component bundle are proven only by the first nightly run

### faz-12/05c-chart-polish — done (fef49d6)
- Has: ui app/charts.tsx (useWidth, Tip, fit; Bars/Line/Donut take w and onTip; crosshair on lines), charts.test.tsx; dashboard tab row scrolls; interim report 3 with before/after images in docs/reports/img/
- Next step uses: node scripts/ui-visual.mjs (all screens green); docs/design-checklist.md
- Run: pnpm -s --filter @specdesk/ui build:app && node scripts/ui-visual.mjs --only dashboard
- Decision: D-156
- Open: tooltips are pointer-only (the data table serves keyboard users); month calendar cut on phones

### faz-12/05b-visual-checklist — done (65fade6)
- Has: docs/design-checklist.md (10 items, per-screen result); tokens.css motion classes sd-fade-in/sd-pop-in/sd-slide-in (reduced-motion off); phone fixes in list.tsx, shell.tsx, dashboard.tsx, report.tsx, table-editor.tsx; ui-visual.mjs page-overflow check
- Next step uses: node scripts/ui-visual.mjs --only report|dashboard for chart screenshots; before set of 05a is the nightly artifact
- Run: pnpm -s --filter @specdesk/ui build:app && node scripts/ui-visual.mjs
- Decision: D-155
- Open: month calendar events cut on phone; example logo text unreadable on dark sidebar; chart label size (05c)

## Tried and dropped
- (none)
