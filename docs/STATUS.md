# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 07-phase-37-close
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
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
| [05-a-workflow-drawn-again](steps/faz-37/05-a-workflow-drawn-again.md) | done | ac646fb |
| [06-silence-one-of-many](steps/faz-37/06-silence-one-of-many.md) | done | 72969a8 |
| [07-phase-37-close](steps/faz-37/07-phase-37-close.md) | pending | |

## Latest handoff notes

### faz-37/06 — done (72969a8)

- What: bars of a signal without `of` silence one key or all: `SilenceMenu` takes `keys`, `DropdownMenu` takes items with `items` (a menu in a menu; long ones scroll).
- `GET /_silences` lists silenced records of signals with `of` too (`ofRecords` in core live/silence.ts), for who may read them; `keySilence` (ui model/silence.ts) puts them in words for every block, `fillSilence` for the text form.
- A key without a value: `keysThere`; `KeyInput` in the page editor offers them, `render --text` names them, `check` names keys of other blocks.
- For the next step: 07 is the acceptance of the phase and the plan of phase 38 (docs/steps/faz-38 is written; look at it again).
- Run: `npx vitest run packages/ui/src/node/silence-text.test.ts packages/ui/src/app/silence.test.tsx packages/server/src/silence.test.ts`
- Decision: D-364 (extends D-357).
- Open: the start package has 2.5 KB left of its 240; a row of a menu in a menu is tried with a mouse only in scripts/ui-signals.mjs, not in jsdom.

### faz-37/05 — done (ac646fb)

- What: `redrawWorkflow`, `workflowLine` (spec redraw.ts): the line of a workflow, and what another line changes, as patch ops and in words (added, changed, gone).
- `scaffold workflow <dir> <object>` prints the line of a workflow that is there; with `--states` it changes it (`redraw` in cli scaffold.ts), over MCP too. The studio has the line above the transitions (`Redraw` in access-editor.tsx, `redrawOps`).
- MG014: records with an option that goes are counted (`countLeft`, core migrate/left.ts) by `db plan` and `db apply`, for every select.
- For the next step: nothing here is needed by 06 (silence one of many).
- Run: `npx vitest run packages/spec/src/redraw.test.ts packages/core/src/migrate/left.test.ts packages/cli/src/scaffold.test.ts`
- Decision: D-363 (extends D-353).
- Open: views, emails and pages that name a state that goes are reported by `check`, not changed; options that go from a multiselect are still refused by the database without a number.

### faz-37/04 — done (f115bbb)

- What: page filters read paths over links and texts: `pageFilter` (spec views.ts, kind `value`), `withValues` (ui page-filters.ts: the values the reader finds, 50 at most), studio offers them where a chart groups by them.
- `$week|$month|$quarter|$year` with whole periods (`$month-1`): `timeParts`, `resolveValue` (spec filter.ts), words by `dynamicText`, in the condition editor of the studio.
- Filters over two links: `linkFilterField` returns `links`; reports, heat maps and picks lead to the records of every group.
- For the next step: nothing here is needed by 05 (a workflow drawn again).
- Run: `npx vitest run packages/ui/src/node/page-filter-far.test.ts`
- Decision: D-362 (changes D-355).
- Open: a page asks for the values of a text filter each time it loads; a text to start with is set in the file, not in the studio.

## Tried and dropped
- (none)
