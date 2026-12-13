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
