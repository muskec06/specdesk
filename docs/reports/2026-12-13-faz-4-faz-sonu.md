# specdesk progress report — 2026-12-13 — Phase 4 phase end

At most 40 lines. Raw data: `python3 scripts/progress.py`.

## Summary
Phase 4 is done: views are data. A YAML file can describe lists, forms with sections/tabs/rules,
kanban boards, master-detail screens, calendars, dashboards and free pages; users keep saved filters
and run bulk actions. Every screen prints as text for agents, and the nightly browser smoke now
opens the board, dashboard and home page (first real-browser look at the charts: fixed clipped labels).

## Completed steps (this period)
| Step | Commit | One sentence |
| --- | --- | --- |
| 09-views-e2e | e2a21e2 | Item views; buyer scenario over HTTP (board, saved filter, bulk, dashboard); smoke screenshots. |
| 10-faz-5-plani | (this push) | Phase 5 steps; expression language (D-063) and hook API (D-064) decided. |

## Metrics
| Metric | Value | Previous | Target |
| --- | --- | --- | --- |
| Tests / status | 344 / green (+ nightly PG + browser smoke green) | 343 / green | green |
| `specdesk check examples/purchasing` | 0.62 s | 0.62 s | < 2 s |
| `schema` summary output | 2191 bytes | 2191 bytes | < 2200 |
| `render --text` per view (bytes) | list 601, form 641, board 467, calendar 331, master-detail 698, dashboard 492, page 1048 | – | < 1.5 KB |
| Agent eval: tokens per task / success rate | – (Phase 6) | – | – |

## New decisions
- D-061 safe markdown pages, `home` start page; D-062 e2e via an item board, smoke seeds via API.
- D-063 own expression language (AST, static check, BigInt decimals); D-064 hooks as named
  TypeScript exports loaded with Node type stripping, inside the save transaction.

## Risks and open questions
- `schema` summary has 9 bytes left → Phase 5 must shorten it before adding workflow lines.
- Purchase order board is read-only until workflow transitions (Phase 5/06).
- Email delivery for notifications needs an external mail service → user decision later; Phase 5 keeps an outbox only.
- License still provisional (D-007) → user decides.

## Next
- Phase 5: 01 expression language, 02 computed fields, 03 hook API, 04–06 workflow, 07 notifications, 08 jobs.
- Needed from the user: nothing blocking.
