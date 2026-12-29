# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 09-phase-34-close
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-29-faz-34-ara-2.md](reports/2026-12-29-faz-34-ara-2.md)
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
| [06-a-value-tells-somebody](steps/faz-34/06-a-value-tells-somebody.md) | done | 895ca7c |
| [07-label-printers](steps/faz-34/07-label-printers.md) | done | eb4852f |
| [08-answers-nobody-reads](steps/faz-34/08-answers-nobody-reads.md) | done | 563cdf6 |
| [09-phase-34-close](steps/faz-34/09-phase-34-close.md) | pending | |

## Latest handoff notes

### faz-34/08 — done (6a49fc5)

- What: packages/server/src/answers.ts (`Answers`: `turn`, `send`, `watch`; `holding` gives an answer in parts its weight), packages/core/src/db/time-limit.ts (`withTimeLimit`, `limitedRows`), `TimeLimitFault`; AP009, AP504; setting `QUERY_TIMEOUT`; server options `answers`, `queryTimeout`
- For the next step: nothing is missing for the close; `scripts/breaks.mjs unread slow` are the two new cases
- Run: `node scripts/breaks.mjs unread slow`
- Decision: D-342
- Checked: 150 connections, answers of 8 MB, nobody reads: +4187 MB without the limits (once the server died of it), +6 MB with them after a garbage collection; while eight are in work the memory rises by up to 530 MB for a moment
- Open: limits hold for each server process; a download paused for a minute is ended; a statement on PGlite is not stopped; what is waiting in the kernel (up to 4 MB a connection) is not counted

### faz-34/07 — done (eb4852f)

- What: packages/ui/src/node/zpl.ts (`printZpl(vms, 203 | 300, origin?)`), bitmap.ts (letters as dots), fit-line.ts (one cut for PDF and ZPL); `zpl` on the PDF routes, for hooks (`PdfRenderer`) and in `source.pdfUrl`/`printMany`; app/print-output.tsx (choice of the file, kept in the browser); DA024
- For the next step: nothing of this is needed; an answer that nobody reads is `statement_timeout` and the send buffer of the API
- Run: `specdesk print examples/inventory item @1 --view roll --format zpl --out label.zpl`
- Decision: D-341
- Checked: a small ZPL reader in the tests finds every text and code of the PDF's layout at both dpi (bars and QR read by ZXing); the browser downloads it (scripts/ui-codes.mjs)
- Open: not tried on a printer; its own font 0 is taken to be no wider than DejaVu; a sheet of labels stays PDF; no sending to a printer. The label of the acceptance run is not in the repo: a repair job like it stands in the tests, `examples/inventory` for the example

### faz-34/06 — done (895ca7c)

- There is: `alerts` of a signal (`when`+`for`+`back` or `silent`, `to`) in spec signals.ts (`signalAlerts`, SG006); core live/alerts.ts (`createSignalAlerts`: `heard`, `look`, `start`), `hub.sure()` and `onValue` in live/signals.ts; table `sd_core.signal_alerts` (schema 35); words in ui model/alert-notice.ts and cli alert-words.ts; studio app/signal-alerts-editor.tsx
- For the next step: nothing special; a server option for words of a notice is `alertWords`
- Run: `npx vitest run packages/core/src/live/alerts.test.ts`
- Decision: D-340 (whoever writes the row first tells; no job, no lease)
- Tried by hand: two servers on PostgreSQL, values sent to both in turn: one notice after 66 s, one when it was over
- `ui-signals` counted the two drawings of a page that opens; it starts to count after them now
- Open: a limit is a fixed number (not `max_temperature` of the machine); no alert for a choice or yes/no; no muting; silence of a source nobody heard since all servers started is not told

## Tried and dropped
- (none)
