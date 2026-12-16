# Eval results

One JSON line per task run (`TaskResult` from `src/harness.ts` plus `round`). No transcripts.

## 2026-12-13 — Sonnet subagent baseline (D-090)

Runner: a Claude Code subagent (Sonnet) per task, using the tools only through the shell
bridge `node packages/evals/dist/agent-cli.js prepare|tools|call|score` (no file access).
Prompt: the task brief, its call limit and `specdesk guide`. Tokens = context growth of
the agent's conversation plus its output (the fixed Claude Code system prompt is left
out). One run per task and round; `seconds` is wall time from prepare to score.

Round 1 ran on c7ea880^; round 2 after the fixes in c7ea880 (spec_patch `list.-` appends and
reports added/replaced paths; deleting an object also drops its view and menu entries;
sample data respects link filters).

| task | round 1: calls / tool errors / tokens | round 2 |
| --- | --- | --- |
| add-field | pass 10 / 2 / 7874 | pass 8 / 0 / 7868 |
| computed-total | pass 12 / 6 / 7920 | pass 6 / 0 / 6488 |
| dashboard-kpi | FAIL 12 / 3 / 12506 | pass 11 / 3 / 9445 |
| filter-view | pass 5 / 0 / 6591 | pass 5 / 0 / 6738 |
| first-object | pass 9 / 5 / 7081 | pass 4 / 0 / 5757 |
| hook-rule | pass 7 / 1 / 6637 | pass 5 / 1 / 6571 |
| workflow-notify | pass 12 / 6 / 9363 | pass 9 / 2 / 8570 |
| workshop-app | pass 23 / 13 / 13382 | pass 19 / 6 / 10502 |

Totals: round 1 passed 7/8, 90 calls, 36 tool errors, median 7.9k tokens; round 2 passed
8/8, 67 calls, 12 tool errors, median 7.3k tokens.

Failure causes, round 1:
1. Deleting the sample `note` left its view and menu entry behind, which cost 2–4 calls per new app.
2. There was no way to append to a list with `spec_patch`, and a dry run did not say what changed, which made dashboard-kpi fail.
3. Sample data broke link filters, so render failed with DV013.

Left after round 2:
- A KPI's settings got written beside `kpi:`. The VW007 message for this case is now clearer.
- WF006: the status field of a workflow must be readonly.

Next: OpenRouter models through `modelAdapter`, 3 runs per task.

## 2026-12-15 — Sonnet subagent rerun, 12 tasks × 3 (faz-9/08a)

Same runner, but the agent fetches its prompt with `agent-cli brief <wd>` (task, call limit,
guide), so the guide (~1k tokens) now counts in the context growth; the 2026-12-13 numbers
had it in the first message, which is left out. Tokens are read from the subagent transcript
(context growth plus output). Rounds 1–3 ran on 2e79bba; round 4 reran two tasks after the
fixes below.

| task | passed | median calls / tool errors / tokens | 2026-12-13 round 2 |
| --- | --- | --- | --- |
| add-field | 3/3 | 11 / 1 / 8565 | 8 / 0 / 7868 |
| add-package | 3/3 | 8 / 1 / 7372 | new |
| add-report | 3/3 | 6 / 0 / 8139 | new |
| computed-total | 3/3 | 6 / 0 / 6267 | 6 / 0 / 6488 |
| dashboard-kpi | 3/3 | 7 / 1 / 8698 | 11 / 3 / 9445 |
| filter-view | 3/3 | 4 / 0 / 7180 | 5 / 0 / 6738 |
| first-object | 3/3 | 5 / 0 / 6142 | 4 / 0 / 5757 |
| hook-rule | 3/3 | 7 / 2 / 7155 | 5 / 1 / 6571 |
| import-rows | 3/3 | 5 / 0 / 7143 | new |
| studio-extend | 3/3 | 12 / 0 / 8576 | new |
| workflow-notify | 3/3 | 13 / 2 / 9859 | 9 / 2 / 8570 |
| workshop-app | 3/3 | 15 / 5 / 9017 | 19 / 6 / 10502 |

Totals: 36/36 passed, 307 calls, 39 tool errors, median 7.8k tokens per task (max 10.7k).
Many tool errors are writes that succeed but leave the app briefly invalid (roles changed
before the objects that use them).

Problems the checks did not catch, and fixes:
1. studio-extend, 2 of 3 runs: `spec_write` over `views/_app.yaml` silently dropped the
   existing overview page. `spec_write` now names the keys it dropped and points to
   `spec_patch`. In round 4 the page was kept.
2. add-package, 3 of 3 runs: a link written with `target:` instead of `to:`. SD010 now says
   "did you mean 'to'?" (also values/choices/enum -> options, formula -> computed).
3. add-field: `list.columns.-` on a view file (the list sits under `views.list`).
   `spec_patch` now suggests the full path ("did you mean 'views.list.columns.-'?").

Round 4: add-package pass 9 / 1 / 7126; studio-extend pass 12 / 0 / 8132, overview kept.

## 2026-12-16 — Sonnet subagent rerun, 12 tasks × 3 (faz-10/06)

Same tasks and adapter as faz-9/08a, on the Phase 10 language (child-row reports, signed
measures, links by key, menu views, `gt`/`lt`, studio extend files). File:
`2026-12-16-sonnet-subagent.jsonl`.

| task | passed | median calls / tool errors / tokens | faz-9/08a |
| --- | --- | --- | --- |
| add-field | 3/3 | 9 / 0 / 7266 | 11 / 1 / 8565 |
| add-package | 3/3 | 9 / 1 / 7356 | 8 / 1 / 7372 |
| add-report | 3/3 | 8 / 0 / 7882 | 6 / 0 / 8139 |
| computed-total | 3/3 | 5 / 0 / 6420 | 6 / 0 / 6267 |
| dashboard-kpi | 3/3 | 12 / 3 / 10510 | 7 / 1 / 8698 |
| filter-view | 3/3 | 6 / 0 / 7411 | 4 / 0 / 7180 |
| first-object | 3/3 | 5 / 0 / 5943 | 5 / 0 / 6142 |
| hook-rule | 3/3 | 6 / 1 / 6824 | 7 / 2 / 7155 |
| import-rows | 3/3 | 7 / 0 / 7500 | 5 / 0 / 7143 |
| studio-extend | 3/3 | 12 / 0 / 8806 | 12 / 0 / 8576 |
| workflow-notify | 3/3 | 10 / 2 / 8410 | 13 / 2 / 9859 |
| workshop-app | 3/3 | 17 / 7 / 10385 | 15 / 5 / 9017 |

Totals: 36/36 passed, 314 calls, 44 tool errors, median 7.6k tokens per task (max 11.6k);
faz-9/08a: 36/36, 307 calls, 39 tool errors, median 7.8k.

Problems the checks did not catch:
1. studio-extend, 2 of 3 runs: `scaffold object` already adds the object to the menu, and the
   agent added it again (round 2 left `loan` twice; round 3 spent its calls fixing an SD012
   and never ran `db_apply`; the scorer's own `db_apply` migrated it). Scaffold now names the
   item it added (`menu: + loan`), and a repeated menu item is VW011.
2. dashboard-kpi round 3 and filter-view round 3 left an IN001 warning (no `tr` label).
3. The scorer runs `db_apply` itself, so a run that never migrates still passes; strictly,
   35/36.

Inventory build rerun (round 3 in `2026-12-15-inventory-build.jsonl`): pass 4/4, 34 calls,
20.0k tokens, no copied ids; see examples/inventory/README.md.
