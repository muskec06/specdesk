# specdesk progress report — 2026-12-15 — Phase 9 phase end

At most 40 lines. Raw data: `python3 scripts/progress.py`.

## Summary
Phase 9 turned the platform into a product: Docker image, production settings, backup and
restore, a docs site, a demo mode, app packages, and nightly checks of speed and of the
container end to end. Version 0.1.0 is prepared with a changelog and a tag-triggered release
workflow; nothing is published until the user decides on outside services. Two validation
steps confirmed the main claims and showed where the spec language must grow next.

## Completed steps (since interim 3)
| Step | Commit | One sentence |
| --- | --- | --- |
| 08b-second-reference-app | 729bb99 | examples/inventory built by an agent through MCP (32 calls, 22k tokens) |
| 08c-phase-9-e2e | fd5efae | nightly container e2e (init, browser, backup/restore, demo reset); tutorial as a test |
| 09-release-and-hosting | a8ff664 | 0.1.0, CHANGELOG, release workflow, roadmap proposal, Phase 10 step files |

## Metrics
| Metric | Value | Previous | Target |
| --- | --- | --- | --- |
| Tests / status | 670 + 11 e2e, nightly 4/4 green | 663 + 11 e2e | green |
| Agent eval, real model | 36/36, median 7.8k tokens | 8/8, 7.3k (Phase 6) | ≥ 10/11, < 10k |
| New app by an agent (inventory) | 32 calls, 22k tokens, no spec edit by hand | – | – |
| List / report p95, 100k orders (CI) | 23 / 50 ms | – | < 200 ms |
| First paint (CI) | 120 ms | – | < 1.5 s |

## New decisions
- D-130: examples/inventory is the second reference app; its gaps feed Phase 10.
- D-131: nightly container e2e; the first-app tutorial runs as a test.
- D-132: 0.1.0 prepared, publishing off until the user decides.

## Risks and open questions
- License (D-007) is still provisional → user.
- Image, npm, docs and demo hosting are not chosen → user; the release workflow waits.
- Reports cannot aggregate child rows; links need ids in data tools → Phase 10 (proposed).
- Tests leave temp folders under /tmp; a long session filled the disk → clean up in tests.

## Next
- Phase 10 — Spec language v2 (6 steps, proposed in PROJECT.md and docs/steps/faz-10/).
- Needed from the user: accept or change the roadmap; license; publishing and hosting choices.
