# specdesk progress report — 2026-12-13 — Phase 5 phase end

At most 40 lines. Raw data: `python3 scripts/progress.py`.

## Summary
Phase 5 is done: business logic is data plus small named hooks. Specs now carry computed and
fetched fields, hooks, workflows with roles, conditions and notifications, and scheduled jobs.
The purchasing example runs the full chain over HTTP and in a real browser: request → approval
(bell) → order with fetched prices and computed totals → approve and send on the board.

## Completed steps (this period)
| Step | Commit | One sentence |
| --- | --- | --- |
| 07b-notifications-ui | 1c51567 | Header bell with unread count, inbox panel, `render --text /_inbox`. |
| 08-scheduled-jobs | 336c6a0 | `jobs:` in app.yaml, own cron parser, leased runner in serve, `specdesk jobs`. |
| 09-logic-e2e | e672b10 | UI scenario over HTTP, hook/transition timings, smoke runs a transition and the bell. |
| 10-faz-6-plani | (this commit) | Phase 6 steps; eval harness (D-080) and MCP (D-081) decided. |

## Metrics
| Metric | Value | Previous | Target |
| --- | --- | --- | --- |
| Tests / status | 406 / green (+ nightly PG + browser smoke) | 387 / green | green |
| `specdesk check examples/purchasing` | 0.68 s | 0.72 s | < 2 s |
| `schema` summary / `schema workflow` | 2189 / 1074 bytes | 2183 / – | < 2200 / < 1200 |
| `render --text` order form (with transitions) | 727 bytes | 727 bytes | < 1.5 KB |
| Save with 2 hooks / transition with notify (PGlite avg) | 8.6 ms / 7.8 ms | – | < 500 ms |
| Agent eval: tokens per task / success rate | – (Phase 6/07) | – | – |

## New decisions
- D-077 bell/inbox; D-078 leased job runner; D-079 logic e2e layout.
- D-080 eval harness (YAML tasks, replay in CI, provider-neutral model adapter); D-081 MCP over stdio.

## Risks and open questions
- Email is only queued → choosing a mail service is a user decision.
- Real eval numbers need a paid model API → user decides provider and budget before faz-6/07.
- Missed job runs are not replayed, job runs have no UI; license still provisional (D-007).

## Next
- Phase 6: 01 MCP read tools, 02 MCP write tools, 03 scaffold, 04 llms.txt + explain, 05 eval harness, 06 eval tasks, 07 model baseline, 08 Phase 7 plan.
- Needed from the user: model provider + budget for evals (before 07); mail service (any time).
