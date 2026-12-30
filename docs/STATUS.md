# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 05-a-workflow-drawn-again
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-30-faz-37-ara.md](reports/2026-12-30-faz-37-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36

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
| 27 | Ready for 0.3 | done |
| 28 | Fewer hooks | done |
| 29 | Values that stay right | done |
| 30 | Living dashboards | done |
| 31 | From what is there | done |
| 32 | At a glance | done |
| 33 | Live values | done |
| 34 | Rounded off | done |
| 35 | In real hands | done |
| 36 | The first hour | done |
| 37 | To the last mile | active |

## Phase 37 — To the last mile

| Step | Status | Commit |
| --- | --- | --- |
| [01-every-word](steps/faz-37/01-every-word.md) | done | 39ac9a3 |
| [02-a-report-to-sign](steps/faz-37/02-a-report-to-sign.md) | done | 1afceb8 |
| [03-records-at-a-server](steps/faz-37/03-records-at-a-server.md) | done | 909d851 |
| [04-pages-by-any-field](steps/faz-37/04-pages-by-any-field.md) | done | 311cdba |
| [05-a-workflow-drawn-again](steps/faz-37/05-a-workflow-drawn-again.md) | pending | |
| [06-silence-one-of-many](steps/faz-37/06-silence-one-of-many.md) | pending | |
| [07-phase-37-close](steps/faz-37/07-phase-37-close.md) | pending | |

## Latest handoff notes

### faz-37/04 — done (f115bbb)

- What: page filters read paths over links and texts: `pageFilter` (spec views.ts, kind `value`), `withValues` (ui page-filters.ts: the values the reader finds, 50 at most), studio offers them where a chart groups by them.
- `$week|$month|$quarter|$year` with whole periods (`$month-1`): `timeParts`, `resolveValue` (spec filter.ts), words by `dynamicText`, in the condition editor of the studio.
- Filters over two links: `linkFilterField` returns `links`; reports, heat maps and picks lead to the records of every group.
- For the next step: nothing here is needed by 05 (a workflow drawn again).
- Run: `npx vitest run packages/ui/src/node/page-filter-far.test.ts`
- Decision: D-362 (changes D-355).
- Open: a page asks for the values of a text filter each time it loads; a text to start with is set in the file, not in the studio.

### faz-37/03 — done (909d851)

- What: `data insert`, `data update` (data-record.ts, also with `--server`), `importAtServer`, `silenceCommand` (data-server.ts); `ImportResult.unchanged`; `csvText` writes amounts by `placesOfCurrency` (cells.ts)
- For the next step: `find` (data-record.ts) knows a record by number, unique text, title, id or `@n`
- Run: `npx vitest run packages/cli/src/data-record.test.ts`
- Decision: D-361
- Checked: the script of the acceptance run works at a running server without curl; an export of three currencies read back changes nothing
- Left out: moving a database and seeding at a server; an update from the command line that changes nothing still makes a version

### faz-37/02 — done (1afceb8)

- What: `footer` and `sign` of a report (spec `footerOf`; `ReportViewModel.footer/sign`; `reportPdf` keeps them with the last line of the table); `app.paper` is the paper wherever none was chosen; `renderReport` has a `Total: <group>` line for each group with a subtotal; a `list` block is headed by the label of its view; both settings in the studio
- For the next step: `footText` (ui print.ts) fills `{company.*}`; the paper is `o.paper ?? model.app.paper ?? 'A4'`
- Run: `npx vitest run packages/cli/src/report-pdf.test.ts`
- Decision: D-360
- Checked: 28 to 45 rows, with and without a total: the lines to sign always share a page with the last line of the table
- Mended: the long test of 37/01 ran out of its 20 seconds on CI (main was red from c5a76ca until this push; c5a76ca itself was pushed with three tests that expected the old words); it has 60 now
- Left out: subtotals in CSV and Excel; a paper of its own for one report

## Tried and dropped
- (none)
