# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 03-a-hook-knows-its-fields
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-30-faz-37-faz-sonu.md](reports/2026-12-30-faz-37-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37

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
| 37 | To the last mile | done |
| 38 | Sure by itself | active |

## Phase 38 — Sure by itself

| Step | Status | Commit |
| --- | --- | --- |
| [01-only-the-tests-a-change-touches](steps/faz-38/01-only-the-tests-a-change-touches.md) | done | 1a7bbce |
| [02-a-hook-asks-the-platform](steps/faz-38/02-a-hook-asks-the-platform.md) | done | d156f2b |
| [03-a-hook-knows-its-fields](steps/faz-38/03-a-hook-knows-its-fields.md) | pending | |
| [04-any-two-specs](steps/faz-38/04-any-two-specs.md) | pending | |
| [05-no-word-of-the-other-language](steps/faz-38/05-no-word-of-the-other-language.md) | pending | |
| [06-records-that-follow-a-change](steps/faz-38/06-records-that-follow-a-change.md) | pending | |
| [07-phase-38-close](steps/faz-38/07-phase-38-close.md) | pending | |

## Latest handoff notes

### faz-38/02 — done (d156f2b)

- What: `checkHookCode` (packages/spec/src/hook-check.ts) finds what a hook asks the machine (clock, chance, network, files, settings) and gives HK003; it blanks comments, texts and patterns first, code inside `${}` counts.
- `// allow HK003: <reason>` on the line or alone before it lets it pass; `check --json` lists these under `allowed`. `hooks/_jobs.ts` is refused only clock and chance; `_shared.ts` counts as a hook.
- For the next step: `ctx.now`, `ctx.today` are as before; the hook reference and `schema hooks` have the rule in one sentence.
- Run: `npx vitest run packages/spec/src/hook-check.test.ts packages/cli/src/index.test.ts`
- Decision: D-367.
- Open: files that hooks import from outside `hooks/` are not looked at, nor a clock reached by another name (`const D = Date`); it finds mistakes, not malice.

### faz-38/01 — done (1a7bbce)

- What: `pnpm test:changed` (scripts/test-changed.mjs) builds and runs the tests that files changed since `origin/main` can touch; `--since HEAD` takes only what is not committed, `--list` runs nothing.
- `readGraph`, `selectTests` (scripts/changed-tests.mjs) follow each imported name through the index files to its module, and count paths written in a test as files it reads (apps, fixtures, documents); schema.ts, codes.ts, package and tool settings ask for every test.
- Numbers, of 338 test files: an app file of training 5 (12 s), ui text/render.ts 88 (5.3 min), core migrate/left.ts 176, purchasing 134; all of them in two shards 9.6 min. A whole step of phase 37 would have touched 227 to 337.
- For the next step: use it inside the step, `pnpm test` before the push.
- Run: `npx vitest run scripts`
- Decision: D-366.
- Open: a type-only import is no edge (the compiler checks those); an index file whose re-export points elsewhere is not followed to its users. Splitting the eval tasks over files made nothing faster.

### faz-37/07 — done (000e1a8)

- What: eval `orders-again` (packages/evals/tasks, app `orders-start`: an app in use is changed), `repairs` run again; an acceptance run with greenhouses; a review of the phase with its fixes.
- Mended: a studio is told values of its own tenant only (`countLeft`, `applyMigration` take `tenantId`), an import sees what a hook changes out of the importer's sight (`changedSince`), `/_silences` counts only what the caller sees, no control characters or passwords of an address in the terminal.
- Texts: WF001 names the key, `objects` shows all of a step, a redrawn workflow says which steps have no roles, filters say `from` or `at least`.
- For the next step: phase 38 has seven steps now; 05 (no word of the other language) and 06 (records that follow a change) come from the acceptance run.
- Run: `npx vitest run packages/core/src/data/import-hook.test.ts packages/core/src/migrate/left.test.ts packages/server/src/silence.test.ts`
- Decision: D-365.
- Open: the changed texts were not run again with a model.

## Tried and dropped
- (none)
