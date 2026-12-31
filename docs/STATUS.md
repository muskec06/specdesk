# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 02b-roles-and-commands-in-their-language
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-30-faz-38-faz-sonu.md](reports/2026-12-30-faz-38-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38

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
| 38 | Sure by itself | done |
| 39 | Told in time | active |

## Phase 39 — Told in time

| Step | Status | Commit |
| --- | --- | --- |
| [01-a-hook-is-checked-where-it-is-written](steps/faz-39/01-a-hook-is-checked-where-it-is-written.md) | done | 5642fc2 |
| [02a-refused-in-their-language](steps/faz-39/02a-refused-in-their-language.md) | done | a4199ef |
| [02b-roles-and-commands-in-their-language](steps/faz-39/02b-roles-and-commands-in-their-language.md) | pending | |
| [03-a-change-in-one-go](steps/faz-39/03-a-change-in-one-go.md) | pending | |
| [04-seen-before-it-is-sent](steps/faz-39/04-seen-before-it-is-sent.md) | pending | |
| [05-days-that-count](steps/faz-39/05-days-that-count.md) | pending | |
| [06-phase-39-close](steps/faz-39/06-phase-39-close.md) | pending | |

## Latest handoff notes

### faz-39/02a — done (a4199ef)

- What there is: `ctx.fail` takes `{ en, tr }`; `Ctx.lang` (users.lang, else `acceptedLang` in server/src/accept-language.ts, else the first language of the app); every error of the API has `text` from `issueWords` (cli/src/notice-words.ts over say-error.ts).
- For the next step: `sayIssue` and its relatives take the objects of a model; names of roles need the app too.
- Run: `npx vitest run packages/cli/src/issue-words.test.ts packages/ui/src/node/plain-words.test.ts`
- Decision: D-375.
- Open: lines of an import and of a bulk action carry no `text` (the screens word them); step 02 was split, 02b has roles and the command line.

### faz-39/01 — done (5642fc2)

- What there is: `checkHookNames` (cli/src/hook-names.ts) compiles `hooks/*.ts` in memory against the types of the spec; `check` and `hook_write` tell HK005 with the nearest name; `scaffold hook` writes `_types.d.ts` with the first hook.
- For the next step: `checkHookNames(dir, model, overrides)` takes texts that are not on disk yet.
- Run: `npx vitest run packages/cli/src/hook-names.test.ts`
- Decision: D-374.
- Open: the start of the server does not check; a `check` with hooks takes about a second longer.

### faz-38/07 — done (4376532)

- What there is: eval `tool-loans` (app `packages/evals/apps/tools-start`), an acceptance run with bicycle repairs, a review of the phase (three medium, seven low, all mended but the blind spots of HK003, which the docs now name).
- Mended: linked titles in notices are asked for again when read (`openLinks` in core/data/notices.ts), erasing takes notices of other records, `someRows` in records.ts tells only who may open the record, the hook of a transition that writes itself is told so (`OWN_RECORD`), `missingInDatabase` in core/db/faults.ts.
- For the next step: 39/01 needs the types of `@specdesk/core` in the command line; `typescript` is already loaded by cli/src/mcp-write.ts.
- Run: `npx vitest run packages/cli/src/notice-titles.test.ts packages/cli/src/old-names.test.ts packages/cli/src/db-move.test.ts`
- Decision: D-373.
- Open: refusals are English, hooks are not checked against their types; phase 39 has both.

## Tried and dropped
- (none)
