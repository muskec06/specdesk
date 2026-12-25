# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 06-phase-27-close
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-25-faz-27-ara.md](reports/2026-12-25-faz-27-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26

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
| 15 | Collaboration | done |
| 16 | Search and views | done |
| 17 | Third reference app | done |
| 18 | Mobile | done |
| 19 | Studio | done |
| 20 | People and daily use | done |
| 21 | Everyday records | done |
| 22 | Time and structure | done |
| 23 | Money and routine | done |
| 24 | Deadlines and approvals | done |
| 25 | Moving in | done |
| 26 | Safe and private | done |
| 27 | Ready for 0.3 | active |

## Phase 27 — Ready for 0.3

| Step | Status | Commit |
| --- | --- | --- |
| [01-upgrade-with-data](steps/faz-27/01-upgrade-with-data.md) | done | 4cefa60 |
| [02-speed-at-size](steps/faz-27/02-speed-at-size.md) | done | 911c85a |
| [03-docs-and-api](steps/faz-27/03-docs-and-api.md) | done | 1678766 |
| [04-security-and-access](steps/faz-27/04-security-and-access.md) | done | 89f3922 |
| [05-acceptance](steps/faz-27/05-acceptance.md) | done | b616eaf |
| [06-phase-27-close](steps/faz-27/06-phase-27-close.md) | pending | |

## Latest handoff notes

### faz-27/05 — done (b616eaf)

- What: a Sonnet and a Haiku subagent built `builds/training.yaml` (one page) from nothing: both 22/22 checks, 113 and 66 calls; both apps looked at in the browser. Numbers: docs/reports/2026-12-25-faz-27-acceptance.md.
- Fixed on the way: `model/say-error.ts` (forms speak plain EN/TR instead of `DV001 …`), arrows enter a list from the page, `page:home` not twice in the menu, hints for a two-link `fetch` and a linked field in a row rule.
- Text output and the API keep the codes; only screens say it differently.
- Open: messages in calendar, Gantt and file fields still show codes; wishes of both models are in the report.

### faz-27/04 — done (89f3922)

- What: `strangers.test.ts` asks every route without a sign-in, without rights and from another organisation: nothing seen, nothing changed.
- `scripts/ui-access.mjs`: 22 screens and 3 dialogs in 4 looks with axe, the daily path by keyboard only; nightly.
- Fixed: a closed dialog gives the focus back, the print page has a `main` landmark.
- `pnpm audit --prod`: no known holes; licences by scripts/licenses.mjs.
- Open: a test by somebody outside, a real screen reader.

### faz-27/03 — done (1678766)

- What: 11 routes were missing in the OpenAPI description; `api-routes.test.ts` names any that is missing or dead.
- Docs: privacy.md, REST API by example (each line was run), "Since 0.2.0 in short" and "Upgrading from 0.2.0" in the changelog.
- An agent followed the tutorials with the docs alone: 18 findings, all fixed; one was a bug: the studio lost the first click after typing (`useHeldEdits`, `useKeptFocus` in studio-draft.tsx).
- Not tried by it: Docker, forms with files.

## Tried and dropped
- (none)
