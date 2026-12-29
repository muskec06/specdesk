# Phase 34 — Rounded off (done)

| Step | Status | Commit |
| --- | --- | --- |
| [01-room](../steps/faz-34/01-room.md) | done | 253018e |
| [02-draft-by-condition](../steps/faz-34/02-draft-by-condition.md) | done | 837c6ac |
| [03-picture-of-a-linked-record](../steps/faz-34/03-picture-of-a-linked-record.md) | done | ef5b7b7 |
| [04-lower-than-its-peers](../steps/faz-34/04-lower-than-its-peers.md) | done | 4622b04 |
| [05-components-go-places](../steps/faz-34/05-components-go-places.md) | done | bbae9cb |
| [06-a-value-tells-somebody](../steps/faz-34/06-a-value-tells-somebody.md) | done | 895ca7c |
| [07-label-printers](../steps/faz-34/07-label-printers.md) | done | eb4852f |
| [08-answers-nobody-reads](../steps/faz-34/08-answers-nobody-reads.md) | done | 563cdf6 |
| [09-phase-34-close](../steps/faz-34/09-phase-34-close.md) | done | 3a3190e |

## Handoff notes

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

### faz-34/06 — done (895ca7c)

- There is: `alerts` of a signal (`when`+`for`+`back` or `silent`, `to`) in spec signals.ts (`signalAlerts`, SG006); core live/alerts.ts (`createSignalAlerts`: `heard`, `look`, `start`), `hub.sure()` and `onValue` in live/signals.ts; table `sd_core.signal_alerts` (schema 35); words in ui model/alert-notice.ts and cli alert-words.ts; studio app/signal-alerts-editor.tsx
- For the next step: nothing special; a server option for words of a notice is `alertWords`
- Run: `npx vitest run packages/core/src/live/alerts.test.ts`
- Decision: D-340 (whoever writes the row first tells; no job, no lease)
- Tried by hand: two servers on PostgreSQL, values sent to both in turn: one notice after 66 s, one when it was over
- `ui-signals` counted the two drawings of a page that opens; it starts to count after them now
- Open: a limit is a fixed number (not `max_temperature` of the machine); no alert for a choice or yes/no; no muting; silence of a source nobody heard since all servers started is not told

### faz-34/07 — done (eb4852f)

- What: packages/ui/src/node/zpl.ts (`printZpl(vms, 203 | 300, origin?)`), bitmap.ts (letters as dots), fit-line.ts (one cut for PDF and ZPL); `zpl` on the PDF routes, for hooks (`PdfRenderer`) and in `source.pdfUrl`/`printMany`; app/print-output.tsx (choice of the file, kept in the browser); DA024
- For the next step: nothing of this is needed; an answer that nobody reads is `statement_timeout` and the send buffer of the API
- Run: `specdesk print examples/inventory item @1 --view roll --format zpl --out label.zpl`
- Decision: D-341
- Checked: a small ZPL reader in the tests finds every text and code of the PDF's layout at both dpi (bars and QR read by ZXing); the browser downloads it (scripts/ui-codes.mjs)
- Open: not tried on a printer; its own font 0 is taken to be no wider than DejaVu; a sheet of labels stays PDF; no sending to a printer. The label of the acceptance run is not in the repo: a repair job like it stands in the tests, `examples/inventory` for the example

### faz-34/08 — done (6a49fc5)

- What: packages/server/src/answers.ts (`Answers`: `turn`, `send`, `watch`; `holding` gives an answer in parts its weight), packages/core/src/db/time-limit.ts (`withTimeLimit`, `limitedRows`), `TimeLimitFault`; AP009, AP504; setting `QUERY_TIMEOUT`; server options `answers`, `queryTimeout`
- For the next step: nothing is missing for the close; `scripts/breaks.mjs unread slow` are the two new cases
- Run: `node scripts/breaks.mjs unread slow`
- Decision: D-342
- Checked: 150 connections, answers of 8 MB, nobody reads: +4187 MB without the limits (once the server died of it), +6 MB with them after a garbage collection; while eight are in work the memory rises by up to 530 MB for a moment
- Open: limits hold for each server process; a download paused for a minute is ended; a statement on PGlite is not stopped; what is waiting in the kernel (up to 4 MB a connection) is not counted

### faz-34/09 — done (3a3190e)

- What: core db/pglite-lock.ts (`lockFolder`, `FolderInUse`), alerts.ts (gathers past twelve notices an hour, `clear` every hour), server answers.ts (gone clients, bodies that do not come, what counts for an organisation), exports counted by size, SG007; eval `cold-rooms`; docs/steps/faz-35
- For the next step: `signalAlerts` and `signalMisfit` in spec signals.ts, `bad` in core live/alerts.ts are where a limit of the record goes in; the schema text of signals is at 1608 of 1610 characters, make room first
- Run: `npx vitest run packages/core/src/db/pglite-lock.test.ts packages/server/src/answers.test.ts`
- Decision: D-343
- Checked: gate and all cases of scripts/breaks.mjs; `serve` and `db verify` on one folder: the second is refused
- Open: notices are counted for each server process; a demo is one person for the limits; the crew of an app can open a report by its address (35/05)
