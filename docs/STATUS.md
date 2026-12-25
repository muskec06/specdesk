# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 04-plain-words
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-25-faz-28-ara.md](reports/2026-12-25-faz-28-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27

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
| 28 | Fewer hooks | active |

## Phase 28 — Fewer hooks

| Step | Status | Commit |
| --- | --- | --- |
| [01a-messages-by-themselves](steps/faz-28/01a-messages-by-themselves.md) | done | 920c5e4 |
| [01b-messages-in-the-studio](steps/faz-28/01b-messages-in-the-studio.md) | done | 4c6e8e5 |
| [02a-reaching-linked-records](steps/faz-28/02a-reaching-linked-records.md) | done | cefcbd9 |
| [02b-counting-linked-records](steps/faz-28/02b-counting-linked-records.md) | done | cf8e54e |
| [03-public-choices](steps/faz-28/03-public-choices.md) | done | 69b3535 |
| [04-plain-words](steps/faz-28/04-plain-words.md) | pending | |
| [05-phase-28-close](steps/faz-28/05-phase-28-close.md) | pending | |

## Latest handoff notes

### faz-28/03 — done (69b3535)

- What: `offer: {<link>: {where, show}}` on forms (spec/public-forms.ts, `offerRefusal`), server/forms.ts (`choicesOf`, `offerFilter`, one answer DV013 per refused pick), `WriteOptions.offers`, public page `Pick` with `choiceText`, studio `Offer`; eval task `public-choice`.
- For the next step: the page says DV013 in words (`public.gone`); the 28/05 brief in evals/builds/training.yaml now asks for the list.
- Run: `pnpm vitest run packages/server/src/forms.test.ts packages/ui/src/app/public-form.test.tsx`
- Decision: D-280 (the list is read as the app, the role still only creates; checked again inside the insert).
- Open: a `where` alone does not stop two at once, a `min` on a count does (docs/site/forms.md); an agent that rewrites app.yaml as a whole loses its label without a word (seen in three runs): a note from `spec_write` would help.

### faz-28/02b — done (cf8e54e)

- What: spec/rollup.ts (`Field.rollup`, `rollupsOver`, SD055), core/data/rollups.ts (`recount` after each write, `recountRecords` locks and counts, `countsOf` for the migration, DV028, MG012); live action `recount`; studio `countable`, `countOps`; eval task `seats-left`.
- For the next step: a public form that books a place goes through the same limit; its refusal is DV028 at the link field.
- Run: `pnpm vitest run packages/core/src/data/rollups.test.ts`
- Decision: D-279 (stored, counted again under a lock, no new version of the counting record, no count over a count).
- Open: the refusal names the field ('left'), not its label (28/04); the nightly keyboard walk failed once at the phone field, not seen again here, it now tells where it stopped; code that writes a table without the records service must call `recount`.

### faz-28/02a — done (cefcbd9)

- What: spec/linked.ts (`walkPath`, `ObjectDef.linked` resolved by the loader), core/data/linked.ts (`linkedCondition` as SQL, `withLinked` and `covers` for one record); `fetch` over two links in records.ts and form.tsx; the studio offers both (`fetchable`, `linkedCondFields`).
- For the next step: a check on one record goes through `covers`, never bare `allows`; `rowOf`, `mayUpdate` and `seesHistory` take the database now.
- Run: `pnpm vitest run packages/core/src/data/linked.test.ts`
- Decision: D-278 (two links at most, the linked value is never copied, not loaded means no).
- Open: open screens do not hear when the linked record changes (in the docs); rules of reminders, emails and `keep` stay on one object. 02 was split: counts are 02b.

## Tried and dropped
- (none)
