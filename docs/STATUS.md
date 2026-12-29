# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 06-a-value-tells-somebody
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-29-faz-34-ara.md](reports/2026-12-29-faz-34-ara.md)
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
| [04-lower-than-its-peers](steps/faz-34/04-lower-than-its-peers.md) | done | 4622b04 |
| [05-components-go-places](steps/faz-34/05-components-go-places.md) | done | bbae9cb |
| [06-a-value-tells-somebody](steps/faz-34/06-a-value-tells-somebody.md) | pending | |
| [07-label-printers](steps/faz-34/07-label-printers.md) | pending | |
| [08-answers-nobody-reads](steps/faz-34/08-answers-nobody-reads.md) | pending | |
| [09-phase-34-close](steps/faz-34/09-phase-34-close.md) | pending | |

## Latest handoff notes

### faz-34/05 — done (bbae9cb)

- What exists: `ctx.href(to, id?)` (`hrefFor` in ui model/views.ts, handed on through `fmtOf`), `Link` of @specdesk/ui (app/screen-link.tsx); tiles of examples/workshop open their machine; `scaffold component --signal` writes links to its records
- For the next step: a notice of a signal can use the same addresses (`/machine/<id>`); watches (core data/watches.ts) already have the pieces of 34/06: `watchStep`, one notice for many, the lease of the jobs
- Run: `node scripts/ui-workshop.mjs` (click, keyboard, way back)
- Decision: D-339
- Text of `schema views`: 5181 of 5195 characters, so 34/06 has to put its words into the topic `signals` (37 left there) or make room first

### faz-34/04 — done (4622b04)

- What exists: `below_peers` and `above_peers` in `marks` of a report's measure (`unlikePeers`, `medianOf` in spec marks.ts; `markPeers` in ui model/marks.ts), the rule in the note of the report, `Mark.median` as a tip and for screen readers; studio: MarksEditor with `peers`
- For the next step: 34/05 is independent of it
- Run: `npx vitest run packages/spec/src/marks.test.ts packages/ui/src/node/marks.test.ts`
- Decision: D-338
- Open: a watch (`watch`) still needs a fixed limit; lists and signals have no peers

### faz-34/03 — done (5164254)

- What exists: `cards.picture` (views.ts `listCards`, `farRef` with files allowed), `RecordCard.image` with `object` and `id` of the record it comes from (model/cards.ts), "Picture from" in cards-editor.tsx; faults of examples/workshop show their machine, wide and on a phone (`ui-workshop`)
- For the next step: a component of the workshop can show the same photo; the lookup of linked records reads pictures and names in one request each for a page of cards
- Run: `npx vitest run packages/spec/src/cards.test.ts packages/ui/src/app/record-tiles.test.tsx`
- Decision: D-337
- Fixed on the way: `ui-studio-signals` waited for a fold that a late drawing had closed; it opens it again
- Open: pictures are the full files, loaded when they come into view, as before

## Tried and dropped
- (none)
