# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 04-lower-than-its-peers
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-28-faz-33-faz-sonu.md](reports/2026-12-28-faz-33-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33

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
| 34 | Rounded off | active |

## Phase 34 — Rounded off

| Step | Status | Commit |
| --- | --- | --- |
| [01-room](steps/faz-34/01-room.md) | done | 253018e |
| [02-draft-by-condition](steps/faz-34/02-draft-by-condition.md) | done | 837c6ac |
| [03-picture-of-a-linked-record](steps/faz-34/03-picture-of-a-linked-record.md) | done | ef5b7b7 |
| [04-lower-than-its-peers](steps/faz-34/04-lower-than-its-peers.md) | pending | |
| [05-components-go-places](steps/faz-34/05-components-go-places.md) | pending | |
| [06-a-value-tells-somebody](steps/faz-34/06-a-value-tells-somebody.md) | pending | |
| [07-label-printers](steps/faz-34/07-label-printers.md) | pending | |
| [08-answers-nobody-reads](steps/faz-34/08-answers-nobody-reads.md) | pending | |
| [09-phase-34-close](steps/faz-34/09-phase-34-close.md) | pending | |

## Latest handoff notes

### faz-34/03 — done (5164254)

- What exists: `cards.picture` (views.ts `listCards`, `farRef` with files allowed), `RecordCard.image` with `object` and `id` of the record it comes from (model/cards.ts), "Picture from" in cards-editor.tsx; faults of examples/workshop show their machine, wide and on a phone (`ui-workshop`)
- For the next step: a component of the workshop can show the same photo; the lookup of linked records reads pictures and names in one request each for a page of cards
- Run: `npx vitest run packages/spec/src/cards.test.ts packages/ui/src/app/record-tiles.test.tsx`
- Decision: D-337
- Fixed on the way: `ui-studio-signals` waited for a fold that a late drawing had closed; it opens it again
- Open: pictures are the full files, loaded when they come into view, as before

### faz-34/02 — done (837c6ac)

- What exists: `draft: { states, where }` on a print view (`draft`, `draft_where` in the model), `checkDrafts` in spec load.ts (VW022 names a role that cannot read a field of the condition), evaluated in `loadPrintView`; studio: "DRAFT also where" (`printOps` with `draftWhere`)
- For the next step: `matches` in model/filters.ts compares numbers as numbers now; `PRINT_PARTS` in spec views.ts gives nested keys of a print their own hints
- Run: `npx vitest run packages/spec/src/not-by.test.ts packages/ui/src/app/print.test.tsx`
- Decision: D-336
- Labels: still no draft on them (D-319), in both forms; the task's "labels follow it" was read as that
- Checked: the condition of the repair shop passes `check` and draws in a small app (its sample records are all open); state and amount together in the tests with purchase orders

### faz-34/01 — done (253018e)

- What exists: DECISIONS.md is a digest by topic (10 KB), all decisions in full in docs/history/decisions-archive.md; view editor as a part of its own (`ViewEditor.ahead()` when the studio opens), `model/page-names.ts`; `ui-access` and `ui-second-step` in the `ui-smoke` job of the night
- For the next step: new decisions go into the table at the end of DECISIONS.md; room now: studio 81.9 of 90 KB (budget lowered from 100), views text 5027 of 5195, start 232.8 of 240
- Run: `node scripts/bundle-size.mjs`
- Decision: D-335
- Measured: longest browser scripts offline 97 s, second-step 86 s, access 82 s, visual 71 s, studio-fit 70 s. Looked at twice: axe on six screens in `ui-visual` and `ui-access`, with other records; left, as it is about 12 s
- Room is still short in the text of `hooks` (18 characters), `workflow` (16) and the general one (11)

## Tried and dropped
- (none)
