# faz-34: handoff notes

### faz-34/01 — done (253018e)

- What exists: DECISIONS.md is a digest by topic (10 KB), all decisions in full in docs/history/decisions-archive.md; view editor as a part of its own (`ViewEditor.ahead()` when the studio opens), `model/page-names.ts`; `ui-access` and `ui-second-step` in the `ui-smoke` job of the night
- For the next step: new decisions go into the table at the end of DECISIONS.md; room now: studio 81.9 of 90 KB (budget lowered from 100), views text 5027 of 5195, start 232.8 of 240
- Run: `node scripts/bundle-size.mjs`
- Decision: D-335
- Measured: longest browser scripts offline 97 s, second-step 86 s, access 82 s, visual 71 s, studio-fit 70 s. Looked at twice: axe on six screens in `ui-visual` and `ui-access`, with other records; left, as it is about 12 s
- Room is still short in the text of `hooks` (18 characters), `workflow` (16) and the general one (11)

### faz-34/02 — done (837c6ac)

- What exists: `draft: { states, where }` on a print view (`draft`, `draft_where` in the model), `checkDrafts` in spec load.ts (VW022 names a role that cannot read a field of the condition), evaluated in `loadPrintView`; studio: "DRAFT also where" (`printOps` with `draftWhere`)
- For the next step: `matches` in model/filters.ts compares numbers as numbers now; `PRINT_PARTS` in spec views.ts gives nested keys of a print their own hints
- Run: `npx vitest run packages/spec/src/not-by.test.ts packages/ui/src/app/print.test.tsx`
- Decision: D-336
- Labels: still no draft on them (D-319), in both forms; the task's "labels follow it" was read as that
- Checked: the condition of the repair shop passes `check` and draws in a small app (its sample records are all open); state and amount together in the tests with purchase orders

### faz-34/03 — done (5164254)

- What exists: `cards.picture` (views.ts `listCards`, `farRef` with files allowed), `RecordCard.image` with `object` and `id` of the record it comes from (model/cards.ts), "Picture from" in cards-editor.tsx; faults of examples/workshop show their machine, wide and on a phone (`ui-workshop`)
- For the next step: a component of the workshop can show the same photo; the lookup of linked records reads pictures and names in one request each for a page of cards
- Run: `npx vitest run packages/spec/src/cards.test.ts packages/ui/src/app/record-tiles.test.tsx`
- Decision: D-337
- Fixed on the way: `ui-studio-signals` waited for a fold that a late drawing had closed; it opens it again
- Open: pictures are the full files, loaded when they come into view, as before

### faz-34/04 — done (4622b04)

- What exists: `below_peers` and `above_peers` in `marks` of a report's measure (`unlikePeers`, `medianOf` in spec marks.ts; `markPeers` in ui model/marks.ts), the rule in the note of the report, `Mark.median` as a tip and for screen readers; studio: MarksEditor with `peers`
- For the next step: 34/05 is independent of it
- Run: `npx vitest run packages/spec/src/marks.test.ts packages/ui/src/node/marks.test.ts`
- Decision: D-338
- Open: a watch (`watch`) still needs a fixed limit; lists and signals have no peers

### faz-34/05 — done (bbae9cb)

- What exists: `ctx.href(to, id?)` (`hrefFor` in ui model/views.ts, handed on through `fmtOf`), `Link` of @specdesk/ui (app/screen-link.tsx); tiles of examples/workshop open their machine; `scaffold component --signal` writes links to its records
- For the next step: a notice of a signal can use the same addresses (`/machine/<id>`); watches (core data/watches.ts) already have the pieces of 34/06: `watchStep`, one notice for many, the lease of the jobs
- Run: `node scripts/ui-workshop.mjs` (click, keyboard, way back)
- Decision: D-339
- Text of `schema views`: 5181 of 5195 characters, so 34/06 has to put its words into the topic `signals` (37 left there) or make room first
