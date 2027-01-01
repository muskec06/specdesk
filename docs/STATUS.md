# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 07-phase-45-close (06 waits for the user)
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2027-01-01-faz-45-ara.md](reports/2027-01-01-faz-45-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44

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
| 39 | Told in time | done |
| 40 | Less code for the usual | done |
| 41 | To be relied on | done |
| 42 | What the clinic missed | done |
| 43 | Moving in and moving on | done |
| 44 | Work taken over halfway | done |
| 45 | What belongs together | active |

## Phase 45 — What belongs together

| Step | Status | Commit |
| --- | --- | --- |
| [01a-records-that-hang-together](steps/faz-45/01a-records-that-hang-together.md) | done | 285fa8e |
| [01b-seen-as-one](steps/faz-45/01b-seen-as-one.md) | done | aa53a3e |
| [01c-corrected-with-its-parts](steps/faz-45/01c-corrected-with-its-parts.md) | done | 09e4058 |
| [02-copies-that-know-their-link](steps/faz-45/02-copies-that-know-their-link.md) | done | 5a94c49 |
| [03-whose-rows](steps/faz-45/03-whose-rows.md) | done | b571606 |
| [04-in-their-language](steps/faz-45/04-in-their-language.md) | done | 02bdd4d |
| [05-moved-in-by-command](steps/faz-45/05-moved-in-by-command.md) | done | 6e598da |
| [06-release-0-3](steps/faz-45/06-release-0-3.md) | waits for the user | |
| [07-phase-45-close](steps/faz-45/07-phase-45-close.md) | pending | |

## Latest handoff notes

### 05-moved-in-by-command — done (6e598da)
- What exists: `data imports|undo` (cli/src/data-imports.ts), `data remove` (data-record.ts), `sameWord` and whole numbers in groups (core/src/data/import.ts), `ID_COLUMN` (export.ts), `passedToday` (ui/src/app/report-mail.tsx).
- For the next step: nothing.
- Run: `npx vitest run --project node packages/cli/src/data-record.test.ts`
- Open: a CSV amount like `1.250` stays a question, as it may be 1.25; only whole numbers are taken with groups.

### 04-in-their-language — done (02bdd4d)
- What exists: `writesIn` (cli/src/emails.ts), `FormatOptions.locale` (ui/src/model/format.ts), `emailLanguages` and `screenLanguages` (spec/src/email-check.ts, IN003).
- For the next step: nothing.
- Run: `npx vitest run --project node packages/cli/src/emails.test.ts`
- Decision: D-405: the words of the platform and the PDF are in English for a language no screen is in.

### 03-whose-rows — done (b571606)
- What exists: `LinkedField.rows` (spec/src/linked.ts): a rule may start in a table (`lines.translator.user=$user`) or in an object that belongs to this one (`line.translator.user=$user`); `linkedCondition` and `withLinked` (core/src/data/linked.ts) ask the rows.
- For the next step: nothing.
- Run: `npx vitest run --project node packages/core/src/data/whose-rows.test.ts`
- Decision: D-404: own rows only = parts with a rule of their own, no masking of table rows.
- Open: a report grouped by links one may not read has several groups named `—`.

## Tried and dropped
- (none)
