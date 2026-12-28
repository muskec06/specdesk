# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 06-measure
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-28-faz-33-ara.md](reports/2026-12-28-faz-33-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32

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
| 33 | Live values | active |

## Phase 33 — Live values

| Step | Status | Commit |
| --- | --- | --- |
| [01-signals-in-the-spec](steps/faz-33/01-signals-in-the-spec.md) | done | af47f24 |
| [02-publish-and-spread](steps/faz-33/02-publish-and-spread.md) | done | 1d7c902 |
| [03-follow-the-values](steps/faz-33/03-follow-the-values.md) | done | b55ab67 |
| [04a-values-on-pages](steps/faz-33/04a-values-on-pages.md) | done | 8bb2b37 |
| [04b-signals-in-the-studio](steps/faz-33/04b-signals-in-the-studio.md) | done | e676b6a |
| [05-hook-and-example](steps/faz-33/05-hook-and-example.md) | done | 1dd8cb8 |
| [06-measure](steps/faz-33/06-measure.md) | pending | |
| [07-phase-33-close](steps/faz-33/07-phase-33-close.md) | pending | |

## Latest handoff notes

### faz-33/05 — done (1dd8cb8)

- What exists: web `app/follow-signals.ts` (`useKept` for blocks and components, `useSignal(name, key?)`), `ComponentModule.signals` → `data.signals` (`SignalNow`), `checkAsked` in spec components.ts (SG001 in component files); server `demo-signals.ts` (`moveSignals`); `scaffold component --signal`; examples/workshop with `send.mjs`; scripts/ui-workshop.mjs (nightly)
- For the next step: `GET /_live?watch=<signal>` and `POST /_signals` are the way to measure; a demo limits writes, so measure without `--demo`
- Run: `pnpm specdesk serve examples/workshop --demo`; `npx vitest run packages/cli/src/workshop.test.ts packages/ui/src/app/signal-component.test.tsx`
- Decision: D-332
- Checked: 2242 tests, 20 browser scripts
- Open: a component cannot link to a record without loading the page anew; `check` sees only signals that are written out, not those from props

### faz-33/04b — done (e676b6a)

- What exists: `/studio/app/signals` (`app/signals-editor.tsx`, `model/signal-editor.ts`); in the page editor `kpi` and `chart` take an object or `signal:<name>` in one choice (`sourceSwitchOps`, `blockTakes` in model/page-editor.ts), limits by `MarksEditor` with `bar={false}`; scripts/ui-studio-signals.mjs (nightly)
- For the next step: nothing of the studio is needed for the hook; `PLANNED` in studio-coverage.test.ts is empty
- Run: `npx vitest run packages/ui/src/app/signals-editor.test.tsx`; `node scripts/ui-studio-signals.mjs` (build:app first)
- Decision: a new figure of a signal with `of` starts without a filter and says so; a signal that a page shows is not removed; choices and yes/no need no `sample` for the preview
- Fixed beside it: blocks of a page and groups of the menu were no list for a screen reader
- Open: a signal is renamed in YAML only; the studio bundle has 2 KB left (97.8 of 100)

### faz-33/04a — done (8bb2b37)

- What exists: `kpi` and `chart` with `signal` (spec views.ts `SIGNAL_BLOCKS`, model block `kind: signal`); web `model/signal-values.ts` (`loadSignalBlock`, `readings`, `signalChart`, `sampleSignals`), `app/signal-block.tsx`; `source.signals(watch)`; `feed.follows(signal, key)`; `render --text --server <url>` with `SPECDESK_TOKEN`; scripts/ui-signals.mjs (nightly)
- For the next step: page editor and the editor of `signals` are 04b; the app in scripts/ui-signals.mjs is what must be possible there; `PLANNED` names 04b
- Run: `npx vitest run packages/ui/src/app/signal-block.test.tsx packages/cli/src/render-signals.test.ts`; `node scripts/ui-signals.mjs` (build:app first)
- Decision: step split into 04a and 04b; D-331
- Fixed beside it: the test "lets others work between two records" was too short for a fast machine (1200 labels now)
- Open: each number with `of` asks for its record by a request of its own, as each `kpi` over records does

## Tried and dropped
- (none)
