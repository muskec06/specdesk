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

## 2026-12-16 — OpenRouter baseline, 12 tasks × 3 (faz-11/04)

The same tasks and limits on two cheaper models from other families through OpenRouter
(`pnpm evals:models`, models in `packages/evals/models.yaml`, cap $5 per model and run).
The model gets the guide as the system prompt, the brief as the user message and the MCP
tools as functions (`src/openrouter.ts`). Tokens are what the API billed, so every turn
counts the whole conversation again; they are not comparable with the subagent counts.
The `db_apply` check is now strict: it fails when the scorer has to migrate. Files:
`2026-12-16-claude-haiku-5.5.jsonl`, `…-after-fix.jsonl`, `2026-12-16-deepseek-v3.2.jsonl`.

Cells: passed · median calls · median billed tokens.

| task | Haiku 5.5 | Haiku 5.5 after fix | DeepSeek V3.2 | Sonnet subagent (faz-10/06) |
| --- | --- | --- | --- | --- |
| add-field | 1/3 · 11 · 42k | 1/3 · 10 · 42k | 0/3 · 15 · 79k | 3/3 · 9 |
| add-package | 1/3 · 10 · 29k | 0/3 · 10 · 22k | 0/3 · 10 · 38k | 3/3 · 9 |
| add-report | 2/3 · 10 · 36k | 3/3 · 9 · 36k | 0/3 · 10 · 49k | 3/3 · 8 |
| computed-total | 0/3 · 6 · 24k | 1/3 · 12 · 39k | 0/3 · 12 · 50k | 3/3 · 5 |
| dashboard-kpi | 2/3 · 11 · 37k | 2/3 · 12 · 50k | 1/3 · 12 · 60k | 3/3 · 12 |
| filter-view | 1/3 · 7 · 29k | 2/3 · 10 · 43k | 0/3 · 12 · 58k | 3/3 · 6 |
| first-object | 0/3 · 10 · 30k | 3/3 · 9 · 32k | 0/3 · 10 · 40k | 3/3 · 5 |
| hook-rule | 0/3 · 12 · 43k | 0/3 · 12 · 48k | 1/3 · 11 · 47k | 3/3 · 6 |
| import-rows | 3/3 · 7 · 33k | 3/3 · 7 · 29k | 2/3 · 10 · 41k | 3/3 · 7 |
| studio-extend | 0/3 · 12 · 30k | 0/3 · 12 · 29k | 0/3 · 12 · 52k | 3/3 · 12 |
| workflow-notify | 0/3 · 15 · 52k | 1/3 · 15 · 52k | 0/3 · 15 · 72k | 3/3 · 10 |
| workshop-app | 3/3 · 17 · 60k | 3/3 · 18 · 68k | 0/3 · 25 · 138k | 3/3 · 17 |

Totals: Haiku 13/36 ($0.17), after the fix 19/36 ($0.18); DeepSeek 4/36 ($0.35); Sonnet
subagent 36/36 (35/36 under the strict `db_apply` check).

Why runs failed: Haiku 15 at the call limit, 6 never migrated, 2 broken specs; after the fix
14 at the call limit and 3 never migrated. DeepSeek 28 at the call limit, 3 never migrated.
The call limits were set from Sonnet runs; these models spend calls on `objects`, `schema`
and a `check` after every write (writes already return the check).

Shared problem fixed: both models edited the spec and never ran `db_apply` (9 of 72 runs).
A passing `check`, `spec_write` or `spec_patch` on PGlite now ends with
`database: N change(s) pending; call db_apply` while the database is behind the spec
(regression: the strict `db_apply` check in 9 tasks and `mcp-data.test.ts`). DeepSeek ran
before the fix.

Other errors both models made, left as they are: writing `views/<object>.yaml` without its
`object:` key (SD002, hint names the keys), rewriting app.yaml without the scaffold's role
`admin` (SD036) and calling `data` before `db_apply` (hint says so).

## 2026-12-16 — Sonnet subagent, strict `db_apply`, 12 tasks × 1 (faz-11/05)

Same subagent runner as faz-10/06 after the faz-11/04 changes (strict `db_apply` check,
pending-migration note). One round. Tokens are the subagent's total as reported by the
runner (about 60k of it is the fixed agent prompt), so they are not comparable with the
earlier transcript-based counts. File: `2026-12-16-sonnet-subagent-strict.jsonl`.

| task | passed | calls | faz-10/06 median calls |
| --- | --- | --- | --- |
| add-field | pass | 7 | 9 |
| add-package | pass | 10 | 9 |
| add-report | pass | 4 | 8 |
| computed-total | pass | 5 | 5 |
| dashboard-kpi | pass | 11 | 12 |
| filter-view | pass | 4 | 6 |
| first-object | pass | 4 | 5 |
| hook-rule | FAIL (did not migrate) | 4 | 6 |
| import-rows | pass | 6 | 7 |
| studio-extend | pass | 12 | 12 |
| workflow-notify | pass | 9 | 10 |
| workshop-app | pass | 17 | 17 |

Totals: 11/12, 93 calls. hook-rule wrote the hook and ran `check` (which named 8 pending
changes) but never migrated; the task's data checks then need the database. Three agents
tried to read app files directly once; the session's permission rules blocked it, and the
scorer counts only bridge calls.

Recommendation: Sonnet-class models are the reference for this toolset (11/12 strict, 36/36
before the strict check). Haiku 5.5 (13–19/36) and DeepSeek V3.2 (4/36) run out of calls on
the same limits. For OpenRouter runs, a model of Sonnet's class is the one to compare
against; cheaper models need fewer exploration calls (e.g. a smaller guide) before their
results say much about the platform.

## 2026-12-18 — theme-layout task, Sonnet subagent (faz-12/06)

New task `theme-layout` (theme + a two-column dashboard with two KPIs and a full-width list)
on `crm-start`, same runner as faz-10/06. Tokens are the subagent's total (with the Claude
Code system prompt), so they are not comparable with the tables above. File:
`2026-12-18-sonnet-subagent-theme.jsonl`.

| rounds | passed | calls (each) | tool errors | note |
| --- | --- | --- | --- | --- |
| 1–3 | 3/3 | 12, 12, 12 (limit) | 2, 2, 4 | all wrote `label:` beside `kpi:` (VW007); one tried `sort` on a list block |
| 4–6 | 3/3 | 10, 9, 10 | 0, 1, 1 | after VW007 names the fix and `schema views` shows `- kpi: {…, label}` |

## 2026-12-18 — Sonnet subagent, release candidate 0.2.0, 13 tasks × 1 (faz-14/02)

Same runner as faz-11/05 (strict `db_apply`; tokens are the subagent's total as the runner
reports it, about 60k of which is the fixed agent prompt). Round 1 on 46e36cc; round 2 reran
the two tasks with problems after the fixes below. File: `2026-12-18-sonnet-subagent-0.2.jsonl`.

| task | round 1: calls / tool errors / tokens | round 2 |
| --- | --- | --- |
| add-field | pass 8 / 0 / 69282 | |
| add-package | pass 8 / 1 / 67583 | |
| add-report | pass 6 / 0 / 70122 | |
| computed-total | pass 5 / 0 / 67204 | |
| dashboard-kpi | pass 11 / 1 / 75229 | |
| filter-view | pass 6 / 0 / 69752 | |
| first-object | pass 2 / 0 / 66843 | |
| hook-rule | FAIL 8 / 4 / 68161 | pass 6 / 1 / 67877 |
| import-rows | pass 5 / 0 / 67495 | |
| studio-extend | pass 11 / 0 / 69211 | pass 12 / 1 / 69002 |
| theme-layout | pass 10 / 0 / 70187 | |
| workflow-notify | pass 9 / 2 / 68840 | |
| workshop-app | pass 20 / 7 / 69510 | |

Totals: round 1 12/13, 109 calls, 15 tool errors, median 69.2k tokens (faz-11/05: 11/12, 93
calls). After the fixes, 13/13.

Problems and fixes:
1. hook-rule (again, as in faz-11/05): `hook_write` passed but never said the database was
   behind, so the agent never ran `db_apply`. `hook_write` now ends with the same
   `database: N change(s) pending; call db_apply` line as the spec tools. Round 2 migrated.
2. studio-extend: `spec_write` over `views/_app.yaml` dropped the existing overview page; the
   "dropped" note came after the loss. `spec_write` now refuses a write that drops pages or
   views (nothing written; hint: spec_patch, or `replace: true`). Round 2 hit the refusal and
   kept the page.
3. dashboard-kpi: a `spec_patch` `set` replaced the example's Trends section, which the agent
   rebuilt from a render. Left as it is: the patch reports the replaced path; the Phase 12
   example page is deeper than the task assumed. Recorded for faz-14/03 review.

## 2026-12-20 — Sonnet subagent, agent proposals, 1 task × 2 (faz-15/05b)

`triage-proposals`: the purchasing example with three suppliers (task `setup`), MCP in agent
mode (`--agent`): every change must be a proposal. Results in
`2026-12-20-sonnet-subagent-proposals.jsonl`.

| task | round 1 | round 2 |
| --- | --- | --- |
| triage-proposals | pass 5 / 0 | pass 5 / 0 |

Both runs found the two suppliers without a tax id, proposed a comment on each, an update
with the version they had listed and a new supplier, each with a reason; nothing was written.
The tool description alone (`real DB: proposals (+reason)`) was enough; the agent guide is at
its size limit and was not changed.

## 2026-12-21 — Sonnet subagent, finding records by search, 1 task × 2 (faz-16/05)

`find-records`: the purchasing example with 30 suppliers and 48 items, MCP in agent mode. The
brief gives only clues (a tax id, an email address, the word "Zephyr" with no hint of the
object); the answers go into three proposals. Limit 12 calls. Tokens are the subagent's total,
as in faz-11/05. File: `2026-12-21-sonnet-subagent-search.jsonl`.

| task | round 1: calls / tool errors / tokens | round 2 |
| --- | --- | --- |
| find-records | pass 9 / 1 / 68390 | pass 7 / 0 / 67641 |

Both runs opened with `q=` across all objects for each clue and never listed a whole object,
so all tool output of a run stayed under 2 KB. There is no run without search to compare
with. Round 1's error was `sort=name` on an object whose field is `item_name` (QL001).

Left as it is: both agents guessed the field `description` and noted that a proposal does not
say whether its fields exist; values are checked only when a person approves.

## 2026-12-22 — helpdesk build, Sonnet subagent (faz-17/02)

One build of `builds/helpdesk.yaml` from an empty app, limit 120 calls. Tokens are context growth
plus output, as for the inventory build. File: `2026-12-22-helpdesk-build.jsonl`.

| build | checks | calls | tool errors | tokens |
| --- | --- | --- | --- | --- |
| helpdesk (7 objects) | 10/10 | 109 | 24 | 98851 |
| inventory, faz-10/06 (for scale) | 4/4 | 34 | 7 | 19976 |

The checks passed but were too weak: two hooks and a link filter did not work, and "my open
tickets" was not met. Gap list and details: examples/helpdesk/README.md. `seconds` was measured
when the run was first scored.

## 2026-12-22 — helpdesk rebuild, Sonnet subagent (faz-17/04c2)

The same brief, prompt and limit with a fresh subagent, after steps 04a–04c1. The acceptance list
grew from 10 to 27 checks: users of one role, updates, transitions and dynamic filters. The first
build scores 21 of 27 on it. Same token measure as above; round 2 in the same file.

| build | checks | calls | tool errors | tokens | wall time |
| --- | --- | --- | --- | --- | --- |
| round 1 (faz-17/02) | 10/10, now 21/27 | 109 | 24 | 98851 | 402 s |
| round 2 (faz-17/04c2) | 27/27 | 59 | 5 | 59584 | 227 s |

One run each, so the size of the gain is a rough figure. The agent reported 50 calls; the log
has 59. Its article, contact filter, overdue and "mine" views need no hook, copy or job any more
(5 objects, 1 hook file instead of 7 and 4).

## 2026-12-22 — Haiku subagent, six tasks × 3 (faz-17/05)

The six tasks Haiku failed most on 2026-12-16, now as a Claude Code subagent that calls the tools
through `agent-cli`. Cells: calls / tool errors / tokens (context growth plus output, without the
fixed agent prompt). Round 1 is the state of faz-17/04c2, round 2 after the first group of fixes
below, round 3 after the second. File: `2026-12-22-haiku-subagent.jsonl`.

| task | round 1 | round 2 | round 3 | Sonnet, round 2 |
| --- | --- | --- | --- | --- |
| add-field | pass 8 / 0 / 12.4k | pass 5 / 0 / 8.8k | pass 5 / 0 / 8.6k |  |
| add-package | pass 7 / 1 / 11.2k | fail 10 / 4 / 20.8k | pass 6 / 0 / 11.3k |  |
| computed-total | pass 10 / 2 / 16.3k | pass 8 / 1 / 14.7k | pass 6 / 0 / 11.6k | pass 4 / 0 / 7.3k |
| hook-rule | pass 6 / 1 / 11.1k | pass 7 / 1 / 12.2k | pass 7 / 1 / 11.5k |  |
| studio-extend | pass 9 / 0 / 16.0k | pass 11 / 1 / 15.1k | pass 11 / 2 / 17.0k |  |
| workflow-notify | pass 13 / 3 / 18.0k | pass 8 / 3 / 15.3k | pass 7 / 2 / 13.6k | pass 5 / 0 / 8.4k |
| **total** | 6/6 · 53 / 7 / 85k | 5/6 · 49 / 10 / 87k | 6/6 · 42 / 5 / 74k | 2/2 · 9 / 0 / 16k |

The pass rate had no room to improve: round 1 already passed all six. The old 13–19 of 36 came
from OpenRouter with another agent loop (and before phases 12–17), so the two are not comparable;
how much of that gain is the platform's is unknown. With one run per cell, the drop in calls
(53 to 42) is a tendency, not a measurement: hook-rule and studio-extend did not get cheaper.

What wasted calls, fixed before round 2:

- Deleting the sample `note` answered "menu now empty", so agents wrote a menu that is not needed.
- The guide did not show the shape of a view file or the menu (`schema views` first, or an error).
- A view file without `views:` was read as an object: "missing required key 'fields'". Now SD011
  names `views`.
- app.yaml rewritten whole lost `currency` (then SD043): the guide says spec_patch.

Fixed before round 3:

- `object:` beside `extend:` gave SD031 and a chain of view errors (the failed run): one SD010 now.
- An object without permissions passed the check and failed at the first insert: the write says so.
- `transitions` or `notify` in the wrong shape: the SD012 hint shows the right one.

Fixed after round 3, not measured: compact fields `book>book!` and `book:link!>book` are accepted.

## 2026-12-23 — after phases 18 and 19 (faz-19/05)

Did the longer spec texts (`schema` 2660 → 2972 characters, `schema views` 2814) make agents
slower or worse? Same prompts, limits and token measure as in faz-17. Cells: calls / tool errors /
tokens. Round 1 is the state of faz-19/04, round 2 after the fixes below. Files:
`2026-12-23-haiku-subagent.jsonl`, `2026-12-23-helpdesk-build.jsonl`.

| Haiku, task | faz-17, last round | round 1 | round 2 |
| --- | --- | --- | --- |
| add-field | pass 5 / 0 / 8.6k | pass 7 / 0 / 10.2k | pass 7 / 0 / 18.2k |
| add-package | pass 6 / 0 / 11.3k | pass 4 / 0 / 10.0k | pass 8 / 0 / 11.8k |
| computed-total | pass 6 / 0 / 11.6k | pass 6 / 0 / 11.0k | pass 7 / 0 / 12.4k |
| hook-rule | pass 7 / 1 / 11.5k | pass 8 / 2 / 12.0k | pass 8 / 2 / 12.1k |
| studio-extend | pass 11 / 2 / 17.0k | pass 8 / 1 / 12.2k | pass 9 / 0 / 11.2k |
| workflow-notify | pass 7 / 2 / 13.6k | pass 11 / 2 / 16.3k | pass 11 / 2 / 17.5k |
| **six tasks** | 6/6 · 42 / 5 / 74k | 6/6 · 44 / 5 / 72k | 6/6 · 50 / 4 / 83k |
| tones-offline (new) | | pass 9 / 1 / 18.9k | pass 10 / 0 / 16.8k |

| Sonnet, helpdesk build | checks | calls | tool errors | tokens |
| --- | --- | --- | --- | --- |
| faz-17/04c2 | 27/27 | 59 | 5 | 59584 |
| faz-19/05 | 27/27 | 70 | 5 | 68153 |

No sign that the texts hurt: every run passes and errors did not grow. Calls did not fall either;
44 and 50 against 42, one run per cell, is within what the same task varies between rounds (4 and 8
for add-package). The fixes did not lower the calls, only the errors they aim at. The texts were
not shortened: most Haiku runs read one topic or none.

- helpdesk: the 11 extra calls are 5 renders, 4 patches, a check and a data call. About five went
  into one gap: a select sorts by its text, so "most urgent first" needs a computed rank.
- add-field, round 2: the agent also called a session tool outside the eval, whose answer is part of
  its 18.2k tokens. Two other agents tried such tools as well (one refused, one read-only).
- Two checks were wrong, not the apps, and were corrected; round 1 is scored with the corrected
  ones. hook-rule inserted the unique code the agent had tried itself; tones-offline expected
  "First Call" where the brief says "first call".

Fixed after round 1:

- `fields:` or a plain list in a form view: the hint shows the shape of `layout`, once.
- A patch of `views.*` sent to the object file: the hint names the views file.
- `sort` inside a filter: the hint says where it goes.
- `render /<object>/<record number>` works, as `data` does.

Seen in both workflow runs that failed a call: `fields:` in a form view. With the new hint the next
write passed (before: a second wrong shape, then a third write).

## 2026-12-23 — after phase 20 (faz-20/06)

New since the last run: selects sort by the place of their options, the field type `multiselect`,
`roles` on pages. Same prompts, limits and token measure; one round, scored before the fixes below.
New task: `choices-order` (a priority list sorted highest first, a field for several choices with a
list that filters on it, a page for one role). Cells: calls / tool errors / tokens. Files:
`2026-12-23-haiku-subagent-phase20.jsonl`, `2026-12-23-helpdesk-build-phase20.jsonl`.

| Haiku, task | faz-19/05, round 2 | faz-20/06 |
| --- | --- | --- |
| add-field | pass 7 / 0 / 18.2k | pass 6 / 0 / 9.6k |
| add-package | pass 8 / 0 / 11.8k | pass 7 / 0 / 13.7k |
| computed-total | pass 7 / 0 / 12.4k | pass 9 / 3 / 13.8k |
| hook-rule | pass 8 / 2 / 12.1k | pass 7 / 1 / 11.3k |
| studio-extend | pass 9 / 0 / 11.2k | pass 9 / 0 / 12.6k |
| workflow-notify | pass 11 / 2 / 17.5k | pass 8 / 2 / 13.6k |
| **six tasks** | 6/6 · 50 / 4 / 83k | 6/6 · 46 / 6 / 75k |
| tones-offline | pass 10 / 0 / 16.8k | pass 8 / 0 / 17.0k |
| choices-order (new) | | pass 12 / 1 / 22.5k |

| Sonnet, helpdesk build | checks | calls | tool errors | tokens |
| --- | --- | --- | --- | --- |
| faz-17/04c2 | 27/27 | 59 | 5 | 59584 |
| faz-19/05 | 27/27 | 70 | 5 | 68153 |
| faz-20/06 | 27/27 | 62 | 3 | 61861 |

Every run passes. One run per cell: differences of a few calls are within the usual spread. The
helpdesk needed no computed rank for "most urgent first" this time and used `multiselect` for tags.
Its report tells of a real fault: `data` ignored `dry_run` on insert and transition, so two trial
calls wrote. The checks did not see it.

Fixed after the round (not measured again):

- An argument a tool does not know is refused with the list of its arguments; before, it was dropped
  in silence. `dry_run` on anything but an import is refused too.
- `spec_patch` starts a views file that is not there yet (choices-order lost a call).
- A role `app.yaml` does not declare: the hint lists the declared ones (computed-total, two calls).
- A link `filter` written as a map: the hint shows the text form (helpdesk, one call).

## 2026-12-23 — after phase 21 (faz-21/06)

New since the last run: `forms` and `keep_deleted` in app.yaml. Same prompts, limits and token
measure. New task: `public-form` (a form for people without an account that makes a deal, with a
role of its own, a label only the form uses and a value it sets). Three earlier tasks ran again for
comparison; the helpdesk build did not, as nothing it uses changed. Cells: calls / tool errors /
tokens. File: `2026-12-23-haiku-subagent-phase21.jsonl` (rounds 3 and 4 are after the fixes).

| Haiku, task | faz-20/06 | faz-21/06 |
| --- | --- | --- |
| choices-order | pass 12 / 1 / 22.5k | pass 12 / 0 / 24.5k |
| hook-rule | pass 7 / 1 / 11.3k | pass 9 / 3 / 14.4k |
| workflow-notify | pass 8 / 2 / 13.6k | pass 10 / 1 / 16.7k |
| public-form (new), before the fixes | | pass 9 / 2 / 24.8k, pass 8 / 2 / 19.9k |
| public-form, after them | | pass 10 / 3 / 20.1k, pass 9 / 2 / 19.8k |

Every run passes. Both first runs of `public-form` gave the form the role of the sales people, which
`check` refuses (FM004). Now the schema says the role is the form's own and the hint names the lines
to write in both files. After that both runs made a role of their own at once, but the calls did not
fall: a role is declared in app.yaml and gets its rights in the object file, and whichever is written
first is refused until the other is there. Both also looked for the form at a wrong route; the guide
now lists `/f/<form>` (not measured again).

## 2026-12-24 — after phase 22 (faz-22/06)

New since the last run: `timezone` in app.yaml, view types `tree` and `gantt`. Same prompts, limits
and token measure. New task: `plan-time` (the clock of an app, an object with a link to itself, a
tree and a time line). Four earlier tasks ran again. Cells: calls / tool errors / tokens. File:
`2026-12-24-haiku-subagent-phase22.jsonl` (`plan-time` rounds 3 and 4 are after the fix).

| Haiku, task | faz-21/06 | faz-22/06 |
| --- | --- | --- |
| choices-order | pass 12 / 0 / 24.5k | pass 12 / 4 / 23.6k |
| hook-rule | pass 9 / 3 / 14.4k | pass 7 / 1 / 13.1k |
| workflow-notify | pass 10 / 1 / 16.7k | pass 11 / 3 / 18.4k |
| public-form | pass 9 / 2 / 19.8k | pass 8 / 1 / 18.9k |
| plan-time (new), before the fix | | FAIL 10 / 0 / 19.4k, pass 10 / 0 / 19.3k |
| plan-time, after it | | pass 10 / 0 / 19.5k, pass 10 / 0 / 20.6k |

All four runs wrote both views without an error. The failed run left the time zone out and said the
app had it already: the schema's line was `app.yaml timezone: Europe/Istanbul (…)`, the very value
the brief asked for, and reads like the file. It now says `<IANA name, e.g. Asia/Tokyo>`. An example
in the schema must look like an example. Two runs of `plan-time` made the state a workflow nobody
had asked for; the brief allows it. Errors in `choices-order`: `multiple: true` on a select, and
`[has]` without quotes in a one-line map.

## 2026-12-24 — after phase 23 (faz-23/06)

New since the last run: currencies per record with rates, `repeat`, `workflow.amend`. Same prompts,
limits and token measure. New tasks: `second-currency` (amounts in two currencies, summed in one) and
`correct-invoice` (a workflow, a corrected copy of a closed record, records that come back). Two
earlier tasks that read the workflow and hook texts ran again. Cells: calls / tool errors / tokens.
File: `2026-12-24-haiku-subagent-phase23.jsonl` (rounds 3 and 4 after the first change of the texts,
5 and 6 after the second).

| Haiku, task | faz-22/06 | faz-23/06 |
| --- | --- | --- |
| hook-rule | pass 7 / 1 / 13.1k | pass 8 / 1 / 13.4k |
| workflow-notify | pass 11 / 3 / 18.4k | pass 11 / 2 / 18.5k |
| second-currency (new), first texts | | pass 14 / 4 / 22.9k, FAIL 13 / 1 / 25.8k |
| after the first change | | pass 12 / 0 / 21.7k, FAIL 14 / 4 / 33.7k |
| after the second | | pass 13 / 2 / 25.4k, pass 11 / 1 / 28.8k |
| correct-invoice (new), first texts | | FAIL 15 / 6 / 49.0k, FAIL 13 / 3 / 36.4k |
| after the first change | | pass 15 / 3 / 33.1k, FAIL 10 / 4 / 24.0k |
| after the second | | pass 14 / 6 / 35.1k, pass 14 / 4 / 35.7k |

Four of the five failed runs built with a hook or a job what the platform does itself. Three had read
`schema hooks` or `schema workflow` but never the schema without a topic; `repeat` was only a name in a
list of keys there, which one run said in its answer. Now `repeat` has a line of its own, `schema
hooks` starts with what needs no hook, and the hint of a missing currency (SD043) names rates. The fifth
wanted sent invoices closed to changes and wrote `where: status=draft` in the permissions, which hides
them from the role altogether; the schema now says so. Every run that locked them needed a hook: locked
states are planned (faz-24/03).

Round 5 of `second-currency` was scored twice: the check inserted a deal without its date, which the
brief never asked for. The check now gives the date. Two runs made one call to a tool outside the
bridge, and one wrote its YAML with a shell script; none of it changed an app.

## 2026-12-24 — after phase 24 (faz-24/06)

New since the last run: `reminders`, `workflow.locked`, `approvals`. Same prompts, limits and token
measure. New task: `contract-deadline` (two roles approve, a locked state, a reminder before a date).
Two earlier tasks ran again. Cells: calls / tool errors / tokens. File:
`2026-12-24-haiku-subagent-phase24.jsonl`.

| Haiku, task | faz-23/06 | faz-24/06 |
| --- | --- | --- |
| hook-rule | pass 8 / 1 / 13.4k | pass 8 / 2 / 11.2k |
| workflow-notify | pass 11 / 2 / 18.5k | pass 7 / 1 / 16.8k |
| contract-deadline (new) | | pass 14 / 4 / 25.3k, pass 11 / 2 / 19.7k |

Neither run of the new task wrote a hook, a job or a counter field: the lines of the schema that say
what needs none (faz-23/06, 24/02, 24/03) are enough. Both put `currency: EUR` on the money field after
the app had none; the hint of that error now says that the currency of app.yaml is used. Four runs are
few: they show that the texts can be followed, not how often.

## 2026-12-25 — after phase 25 (faz-25/06)

New since the last run: `send` on prints and transitions, details of the organisation, `scaffold … from`
a sheet. Same prompts, limits and token measure. New task: `quote-by-email` (a print with the
organisation's name and tax number, sent to the customer after a transition). Cells: calls / tool
errors / tokens. File: `2026-12-25-haiku-subagent-phase25.jsonl` (round 2 after the change of the texts).

| Haiku, task | earlier | faz-25/06 |
| --- | --- | --- |
| workflow-notify | pass 7 / 1 / 16.8k (24/06) | pass 10 / 0 / 27.8k |
| app-from-sheets | first run with Haiku | pass 13 / 1 / 21.9k |
| quote-by-email (new), first texts | | FAIL 16 / 6 / 48.4k, FAIL 15 / 3 / 35.0k |
| after the change | | pass 16 / 8 / 32.9k, pass 14 / 2 / 38.9k |

Both failed runs built an object `organisation` of their own, one with a hook to link every quote to
it: that the platform keeps these details stood only at the end of the line on prints. `schema` now has
a line for it, `schema views` shows how sections look, `schema workflow` says what `send` does. One run
still tried `company.tax_no` in app.yaml; the hint of that error now names the page. Six runs are few.

## 2026-12-25 — after phase 26 (faz-26/06)

New since the last run: `personal` on fields and `keep` on objects. Same prompts, limits and token
measure. New task: `personal-keeping` (fields about a person, erased two years after a date when
rejected). Cells: calls / tool errors / tokens. File: `2026-12-25-haiku-subagent-phase26.jsonl`.

| Haiku, task | faz-26/06 |
| --- | --- |
| personal-keeping (new) | FAIL 8 / 1 / 11.9k, pass 7 / 1 / 11.1k, pass 8 / 1 / 11.7k |
| first-object | pass 5 / 1 / 7.9k |

The failed run marked the fields and wrote `keep` as the others did, but called the field
`applicant_name`: the brief did not name it and the check expected `name`. The brief names the fields
since, and the third run had it. All three wrote the object before its new role was in app.yaml and
got SD036, which said what to do. One run thought that an admin role was missing: `admin` is built in.
Four runs are few.

## 2026-12-25 — acceptance for 0.3 (faz-27/05)

A new app from one page: `builds/training.yaml` (a training centre: four objects, two workflows, seats
that run out, rows by a linked user, a public form, personal data with a keeping time, a reminder, a
calendar, board, report, print and home page). It is no app of the repository and was written after the
platform. Acceptance has 22 checks, most of them by data and as other roles. Limit 120 calls.
Tokens here are the whole conversation with the fixed prompt, so they are not those of the runs above.
File: `2026-12-25-training-build.jsonl`.

| Model | checks | calls / tool errors | tokens |
| --- | --- | --- | --- |
| Sonnet subagent | 22/22 | 113 / 28 | 107.5k |
| Haiku subagent | 22/22 | 66 / 8 | 105.8k |

Both apps worked in the browser without a change. Both found the same ways
around the same limits: the user of a trainer copied to the session for the row rule, a hook for the seats.
Sonnet lost nine calls to `fetch: session.course.price`: the message said "invalid format" only. It says
now how to come two links far; the message for a linked field in a row rule does as well. The home page
stood twice in the menu when it was listed there; it no longer does.

What both missed (for the list of wishes, not fixed here): an email that the platform sends by itself to an
address in a record; a list of open sessions on a public form; a count of linked records without a hook.
Haiku made one call to a documentation tool outside of the bridge; it had nothing on specdesk. One run
each is few.

## 2026-12-25 — emails to people outside (faz-28/01b)

New since the last run: `emails` on objects, which both models missed in the training build. New task:
`booking-email` (one after a transition, one three days before a date). Same prompts and token
measure as phase 26, limit 14 calls. File: `2026-12-25-haiku-subagent-emails.jsonl`.

| Haiku, task | faz-28/01b |
| --- | --- |
| booking-email (new) | pass 10 / 1 / 14.0k, pass 7 / 2 / 14.6k, pass 11 / 2 / 15.5k |

All three found `emails` in the reference and wrote both without a mistake in them. The errors were a new role
that was not in app.yaml yet and a status that was not `readonly`. Two said that they had to guess how the
dated one is written: the line in `specdesk schema` names the kind of each value now, and the route
that shows a written email. The brief names what is wanted, so it does not show that a model thinks
of `emails` in a long brief; the training build checks that now. Three runs are few.

## 2026-12-25 — counts of linked records (faz-28/02b)

New since the last run: `count` and `sum` on fields, with a limit on a formula of them. New task: `seats-left`
(seats taken and left, income, no confirmation too many). Same prompts and token measure as phase 26, limit
14 calls. File: `2026-12-25-haiku-subagent-counts.jsonl`, rounds 1–3 with the first wording, 4–6 with the second.

| Haiku, task `seats-left` | calls / errors / tokens | hooks written |
| --- | --- | --- |
| first wording | pass 14 / 6 / 24.4k, pass 14 / 4 / 21.0k, FAIL 9 / 3 / 14.3k | 1, 1, 1 |
| second wording | pass 12 / 2 / 16.4k, pass 9 / 4 / 15.2k, pass 7 / 3 / 15.5k | 0, 0, 0 |

The one that failed read only `schema workflow`, which did not name counts, and wrote a hook with a mistake in
it. The two others used the counts, but wrote a hook beside them against two confirmations at once. The
reference says now that the limit holds for two at once, and the workflow and hook topics name counts. The
errors left are a role and a currency that app.yaml did not have yet. Three runs each are few.

## 2026-12-25 — choices on a public form (faz-28/03)

New since the last run: `offer` on forms. New task: `public-choice` (two objects, a public form that lets a visitor
choose one of the free flats and shows only title and rent). Same prompts and token measure, limit 14 calls.
File: `2026-12-25-haiku-subagent-choices.jsonl`.

| Haiku, task `public-choice` | calls / errors / tokens |
| --- | --- |
| three runs, all pass, no hook | 13 / 6 / 15.2k, 11 / 3 / 16.2k, 11 / 3 / 15.2k |

All three wrote the right condition and fields from one read of the reference. The errors are the ones of the
last runs: a currency on the field, a role that app.yaml did not have yet, a link to an object written later.
One rewrote app.yaml as a whole and lost the app's label with it, as runs before did.

## 2026-12-25 — the training build again (faz-28/05)

The one-page brief of faz-27/05, which now also asks for the emails, the seats and the list on the public form in the
way of the spec. 22 checks, limit 120 calls. Tokens are the whole conversation, as then.
File: `2026-12-25-training-build-phase28.jsonl`.

| Model | checks | calls / tool errors | tokens | hooks (functions) |
| --- | --- | --- | --- | --- |
| Sonnet subagent, faz-27/05 | 22/22 | 113 / 28 | 107.5k | 7 |
| Sonnet subagent, now | 22/22 | 112 / 28 | 103.8k | 4 |
| Haiku subagent, faz-27/05 | 22/22 | 66 / 8 | 105.8k | 5 |
| Haiku subagent, now | 22/22 | 55 / 15 | 112.0k | 1 |

Neither wrote a hook for seats, prices, own sessions or emails: they used `count`, `fetch` over two links, a row rule
over a link, `emails` and `offer`. Both public forms were tried over HTTP afterwards: the list holds only open
sessions with places, a request is taken, another id is refused (DV013). The apps were not looked at in a browser.

- What is left: a hook for "ends after it starts" (both); copies of the course's name for the public list, reports
  and prints (both); three hooks that keep those copies fresh (Sonnet; Haiku left them stale and said so).
- Calls and tokens are about the same: the work saved on hooks went into more data and screens. Most errors
  are one error of app.yaml repeated at each write of another file until it is mended.
- One run per model is few. The brief names what is wanted, so it does not show what they would think of alone.

## 2026-12-25 — rules between fields (faz-29/01a)

New since the last run: `checks`. New task: `rules-between-fields` (one object with a workflow and three rules in words:
ends after it starts, no more people than places, done needs an end). Limit 12 calls.
File: `2026-12-25-haiku-subagent-rules.jsonl`; rounds 1–3 are the first wording, 4–6 the second.

| Haiku, task `rules-between-fields` | calls / errors / tokens | hooks |
| --- | --- | --- |
| first wording | pass 10 / 2 / 15.0k, FAIL, pass 12 / 2 / 13.9k | 0, 1, 1 |
| second wording, all pass | 11 / 2 / 14.6k, 10 / 3 / 15.1k, 11 / 2 / 15.7k | 0, 0, 0 |

Two of the first three read the hook topic, which named `checks` only at the end of a long list, and wrote a hook. The
hook and workflow topics start with the rule now, the guide shows it, and `hook_write` says so for a hook that only
refuses. The one that failed had made its workflow field `required`, which no insert could then meet; the platform
sets the first state now. Three runs each are few.

## 2026-12-25 — copies that follow (faz-29/02)

New since the last run: `live: true` beside `fetch`. New task: `copies-that-follow` (courses, sessions, bookings; a
booking shows the name of the course as it is now and the price as it was). Limit 12 calls.
File: `2026-12-25-haiku-subagent-copies.jsonl`.

| Haiku, task `copies-that-follow` | calls / errors / tokens | name, price | hooks |
| --- | --- | --- | --- |
| round 1, pass | 12 / 5 / 14.4k | follows, stays | 0 |
| round 2, FAIL | 12 / 6 / 14.0k | follows, stays | 0 |
| round 3, pass | 12 / 3 / 15.5k | follows, stays | 0 |

All three told the two kinds of copy apart at the first try. The one that failed had no call left for `db_apply`: money
needs a currency in app.yaml, the brief named none, and each file written meanwhile told so again. The brief says EUR
from now on; these rounds are of the wording before. None had calls left to try the rename; the checks did.

The training app that Sonnet built in phase 28 had three hooks to keep copies of the course fresh. In a copy of it all
three went for `live: true` (and one rule in `checks`); the migration filled the records, and a renamed course had its
new name on its sessions and bookings.

## 2026-12-26 — the training build a third time (faz-29/05)

The brief of faz-28/05, unchanged: 22 checks, limit 120 calls, tokens of the whole conversation. New in the platform:
rules between fields, copies that follow, names over links, lists in groups. File: `2026-12-26-training-build-phase29.jsonl`.

| Model | checks | calls / tool errors | tokens | hooks (functions) | copies made only to be shown |
| --- | --- | --- | --- | --- | --- |
| Sonnet subagent, faz-28/05 | 22/22 | 112 / 28 | 103.8k | 4 | yes |
| Sonnet subagent, now | 22/22 | 97 / 19 | 95.6k | 0 | none |
| Haiku subagent, faz-28/05 | 22/22 | 55 / 15 | 112.0k | 1 | yes |
| Haiku subagent, now | 22/22 | 84 / 16 | 109.5k | 0 | none |

The first two builds without a line of code. Both wrote "ends after it starts" as a rule, named the course over links in
reports, prints and on the public form, and grouped the sessions by course. This time the apps were opened in a browser:
home page, grouped list, calendar and report or list of each look right. Emails, reminders and keeping times were not run.

- Mended after it: `data` takes a title for the id (Sonnet tried a course by its name four times), `render /booking/board`
  names the right address of the view (Haiku tried it twice), errors of other files take one line since 29/04.
- Left: a field in braces in the title of a print is printed as it stands; "'left' must be at least 0" is no sentence for an
  office; `data` cannot delete, so rows made to try a rule stay.
- One run per model is few, and both names of new parts are in the guide they read.

## 2026-12-27 — a living dashboard (faz-30/07)

New since the last run: page filters, cross tables, the year so far beside the last, marks. New task: `living-dashboard`
(two objects, a page with a shop and a period for all its blocks, a report with months across and limits). Limit 14
calls, 11 checks. File: `2026-12-27-subagent-living-dashboard.jsonl`; tokens are not in it, a run took 73k to 81k with
the subagent's own instructions.

| Model | wording | checks | calls / errors | what was missing |
| --- | --- | --- | --- | --- |
| Sonnet, round 1, pass | before | 11/11 | 14 / 1 | – |
| Haiku, round 1, FAIL | before | 9/11 | 14 / 7 | marks, the year before |
| Haiku, round 2, FAIL | before | 9/11 | 14 / 7 | the migration, the year before |
| Haiku, round 3, pass | after | 11/11 | 14 / 4 | – |
| Haiku, round 4, pass | after | 11/11 | 13 / 2 | – |
| Haiku, round 5, pass | after | 11/11 | 11 / 3 | – |

The first two asked for what they needed by names of their own: `pivot`, `thresholds`, `rules`, `compare:
previous_year`, `columns: [sold_on:month]`, and `menu.-` in a file without a menu. The errors did not lead on. Now they
say the right form for each, `menu.-` begins the menu, and the guide names `columns` and `marks`. After that all three
passed; the filters of the page were right at the first or second try in every run but one. Three runs are few.

- Left: four of the six runs wrote `columns: sold_on:month` without the group first; the error costs one call.
- The last three looked at an empty report and page: `render` shows no sample rows once the database is there.

## 2026-12-28 — moving in, and stricter records (faz-31/09)

**Acceptance run: an old database moves in.** Sonnet and Haiku each got the address of a PostgreSQL database (the shop of
`packages/cli/fixtures/old-shop.sql` with 100 orders of 300 lines and 6 other tables with rows), the command line and
the docs, and built what the daily work needs: orders by state with their sum, prices typed in the list, a pattern and a
barcode on the SKU, a label, a page with stacked months, a report that tells the store. Both did it, with about 30 and
18 shell calls in under two minutes: every row is there, and the sums (€6,800.00; 476, 612 and 680 for the first months)
are those of the old database, counted there by hand. Neither saw the notice after two hours.

What cost them something, mended after it:

- `specdesk <command> --help` was refused (both); it says now how the command is written.
- A unique key over the lines of an order was dropped without a word; it is listed with what is left out.
- "not taken: line_total" still came after the field was there as computed.
- `render …/views/label` said that prints "are not rendered yet"; it names the route now.

**New task `strict-stock`:** a pattern, fields unique together, a barcode and a label, typing and sums in a list, a
stacked chart, a notice at a limit. Limit 16 calls, 15 checks. File: `2026-12-28-subagent-strict-stock.jsonl`.

| Model | checks | calls / errors | note |
| --- | --- | --- | --- |
| Haiku, round 1, pass | 15/15 | 14 / 8 | 14/15 at first: the check asked for the part's name in a report, which the brief had not said; the check was mended |
| Haiku, round 2, pass | 15/15 | 13 / 8 | – |

Both wrote `app.yaml` anew without the role that another object used, and each write after it repeated the error; the
hint named only the roles left. It now says to add the missing one. Both put `back: 5` beside `watch`, which the hint of
VW020 shows. Two runs are few, and both had the schema with every new key in it.

## 2026-12-28 — at a glance (faz-32/10)

**New task `open-days`:** a list as cards with a strip of states, a print that says it is a draft, a transition its
creator may not make, and a page with what needs somebody, a heat map and a funnel. Limit 14 calls, 11 checks. File:
`2026-12-28-subagent-open-days.jsonl`.

| Model | checks | calls / errors | note |
| --- | --- | --- | --- |
| Sonnet, pass | 11/11 | 11 / 1 | asked the schema for views and workflow first |
| Haiku, pass | 11/11 | 14 / 5 | guessed `layout: cards`, `big_number`, `starts_at:weekday`; each error led to the right form |

Haiku wrote `app.yaml` anew without the role of an object that was there, and then deleted that object to be
rid of the error. With rows in it `db apply` would have refused without `--allow-destructive`, but nobody had asked for it. One run for each model is few.

**Acceptance run: a bicycle repair shop.** Sonnet got the words of a customer, the command line and the docs, and built
jobs with a photo as cards, counts, late jobs, a heat map, a funnel, the OK of a boss who did not write the job, 50 x 25 mm
stickers with QR codes for many bikes in one PDF, and a coloured scale from 1 to 5 as a component that edits. 19 shell
calls in under four minutes. It tried the refusals through the API and the scale in a browser, checked the history and
restored a backup. All of it worked; these it could only do in part:

- `draft` on a print goes by the state only; the shop wanted it for jobs over 300 euros.
- The cards show a picture of the record itself, not that of the linked bike.
- The funnel counts jobs that are still open as not collected yet; that is what it says, but not what "lost" means.

Mended after it: an attachment with `fetch` was told to write `fetch`; an unknown type of a component's prop did not name
the known ones; an upload without a name was told to send JSON; a label as text showed an example address as if it were real.

## 2026-12-28 — Live values (faz-33/07)

**New task `live-values`:** ovens that report their temperature, a counter only the boss sees, and a page with a figure,
lying bars with limits and the counter. Limit 14 calls, 8 checks. File: `2026-12-28-subagent-live-values.jsonl`.

| Model | checks | calls / errors | note |
| --- | --- | --- | --- |
| Sonnet, pass | 8/8 | 12 / 3 | role of its own for each source, samples, limits, all on the first try |
| Haiku, fail | 7/8 | 14 / 5 | everything but the lying bars: `chart: bar` instead of `hbar`; had no call left to look at the page |

The checks were mended once after the runs, as they asked for more than the brief: they wanted the word `shop` on the page,
where both had given the figure a label, and put in an oven of the same name as Haiku had. Both runs were scored anew.

What it changed: `schema signals` says which chart is lying, how limits are written, and that samples are shown without a
database only (Sonnet waited for them on the real one). Still open: a decimal has no number of places to show; `objects` says
that a spec has errors without naming them. One run for each model is few.

## 2026-12-29 — Rounded off (faz-34/09)

**New task `cold-rooms`:** rooms that report their temperature, a notice above a limit and one for silence, deliveries as
cards with the photo of their room, a print that is a draft by a condition, and a report that marks who stands out.
Limit 14 calls, 10 checks. File: `2026-12-29-subagent-cold-rooms.jsonl`.

| Model | checks | calls / errors | note |
| --- | --- | --- | --- |
| Sonnet, pass | 10/10 | 14 / 5 | wrote the objects before their roles, and `currency: EUR` on the field; ended with a decimal instead of money |
| Haiku, fail | 9/10 | 14 / 5 | all of it but `back: 7` instead of `back: 1`: the alert would have been over at 1 degree only |

Picture over a link, draft by a condition and the peers were right in both, on the first try. What it changed: `back` far
from its limit is a warning that says where the alert is over (SG007), `schema signals` says it too, and a currency on a
money field is told where to go. Both missed a number of places for a decimal signal again. One run for each model is few.

**Acceptance run: a cheese dairy.** Sonnet got the words of a customer, the command line and the docs: cellars that report
temperature and humidity, batches as cards with the photo of their cellar, a report that marks the cellar that stands out, a
plan of the cellars as an own component that opens them, a delivery note that is a draft by a condition, and a label of
70 x 40 mm for a Zebra printer of 300 dpi. About 35 shell calls in 12 minutes. It tried the refusals, sent values to a running
server and saw the notices arrive, and checked the history. All wishes work; the label was not tried on a printer. It left open:

- The crew can open the weight report by its address: a view has no roles, only a page does.
- The chart of its page does not mark what stands out; the report and the component do.
- `render --server` wants `DATABASE_URL`, so live values of a server on a local database cannot be shown as text.

Mended after it: a second program on the same local database broke it without a word (D-343); a `list` block took a report
and drew a plain list; the hint for `watch` with peers; `scaffold component --signal` for a component a page names already.

## 2026-12-29 — In real hands (faz-35/08)

**New task `kilns`:** a live value with the limit of its own record, a funnel as the chart of a report, a report that only one
role finds and that tells who falls behind the others, and a bar chart that marks them. Limit 14 calls, 11 checks. File:
`2026-12-29-subagent-kilns.jsonl`.

| Model | checks | calls / errors | note |
| --- | --- | --- | --- |
| Sonnet, pass | 11/11 | 13 / 2 | one error for the order of its writes, one was its own check that a seller does not find the report |
| Haiku, fail | 2/11 | 14 / 8 | never read `schema views`: guessed `title`, `x`, `y`, `of` and `by` for a chart, `marks` beside the measures; no database, no funnel, no `watch` |

What it changed: `marks` beside `measures` and `by: <field>` of a chart are told where they belong, and a run that leaves no
database is scored, not broken off. One run for each model is few.

**Acceptance run: a bakery.** Sonnet got the words of a customer, the command line and the docs: ovens with their own highest
temperature, orders of shops with a funnel, shops that stand out, a report for the manager alone, rows from CSV, steps and a photo
from the command line with and without a server. It took 14 minutes, no curl and no look at the examples. All wishes work. It left open:

- `scaffold workflow` made a chain out of states that branch.
- Records without `naming` have only a UUID, and with a server running no command tells it.
- Live values are sent by a script of one's own; the text of a record page does not show them.

Mended after it: `render --text` of a database showed the admin screens to users who are no admins; `data transition` takes `@n`,
as `render` does, and names the steps that a state allows; "this has not happened yet" about the history could be read both ways.

## 2026-12-30 — The first hour (faz-36/07)

**New task `repairs`:** a list, a report and a figure filtered or grouped by a field of a linked record, a workflow that
branches, numbers, and a live value without a record that tells somebody. Limit 14 calls, 14 checks. File:
`2026-12-30-subagent-repairs.jsonl`.

| Model | checks | calls / errors | note |
| --- | --- | --- | --- |
| Sonnet, fail | 13/14 | 14 / 4 | all but the start page: the last write was the 15th call; two were lost to `currency: EUR` on the field, two to a filter written as a map |
| Haiku, fail | 11/14 | 14 / 5 | the list and the report only as blocks of the start page, not as views; the rest works |

The branching workflow, the numbers and the live value were right in both. What it changed: `schema` shows `currency: EUR` in
app.yaml and no longer lists `currency` on the money field, which models of three rounds took for its place; the query line says
`link.f=v`. The changed texts were not run again. One run for each model is few.

**Acceptance run: a lift service.** Sonnet got the words of a customer, the command line and the docs: ten old calls that get
numbers, a workflow that goes back, open calls of one city, a chart that leads to them, costs with totals for each city as PDF, motors
with their own limit, a telephone line whose alert is switched off for a day, an accountant and a program at the lift
without the database. About 30 shell calls in 7 minutes, no look at the browser. Nearly all wishes work. It left open:

- A report has no place to sign, and its text form leaves out the subtotals that the PDF has.
- `i18n export` does not list names the app made up itself (fields, steps without a label).
- No command writes a record to a running server or silences an alert; it used curl for both.
- A text field such as the city cannot be a filter of a page; a changed workflow cannot be drawn again.

Mended after it: the notice about a live value without a record came without a word (only a record could be "in reach"); the
docs showed a filter `start_of_year` that does not exist; the help of `scaffold workflow` shows a way back.

## 2026-12-30 — To the last mile (faz-37/07)

**New task `orders-again`:** an app that is in use is changed: a state in the middle of a workflow and one that goes, with roles,
condition, notice and a comment that have to stay; a report of this month with a text and lines to sign; a page filter over a
link. Limit 10 calls, 14 checks. `repairs` was run again, with the texts phase 36 had changed. File:
`2026-12-30-subagent-orders-again.jsonl` (both tasks).

| Task | Model | checks | calls | note |
| --- | --- | --- | --- | --- |
| orders-again | Sonnet, fail | 13/14 | 10 | all but `db_apply`, which would have been the 11th call; three went to a state named in `final` |
| orders-again | Haiku, pass | 14/14 | 10 | |
| repairs | Sonnet, pass | 14/14 | 14 | was 13/14 |
| repairs | Haiku, fail | 13/14 | 14 | was 11/14; `db_apply` missing after three writes with an app name of `bike-rental` |

Nobody used `scaffold workflow` for a workflow that is there; both patched the file, and nothing of the old steps was lost. What it
changed: WF001 names the key (`'rejected' in final is not an option`), `objects` shows conditions, fields and notices of the steps and
the final states, `schema` names `$month` itself and says `readonly: true`. The changed texts were not run again.

**Acceptance run: greenhouses.** Sonnet got the words of a customer, the command line and the docs: a workflow changed while three
records are in the state that goes, a report to sign on Letter paper, a first page that follows town and period, a nightly file, half
of the readers Turkish, one of ten pumps silent. About 31 shell calls in 6 minutes, no look at the browser. All wishes work but "no
word of the other language". It left open:

- Titles of notices take one text for all languages and print stored values; the history names steps and states that went by their
  names in the file; a new user has no language until they choose one.
- Records in a state that goes can only be moved by a step added for it; no command moves them.
- A yes/no field without `default` is empty and not counted by `=false`; a later `default` leaves old records empty.
- curl for signing in, for silencing a pump (a person does that, not a key), for the language of a user.

The first two and the third are steps 05 and 06 of phase 38. Mended after it: a redrawn workflow says which new steps have no roles;
filters in words say `from` or `at least`, not both; the docs say how records leave a state that goes; the refusal of a language names
its key.

## 2026-12-30 — Sure by itself (faz-38/07)

**New task `tool-loans`:** a tool rental needs three rules that take code: a due date from a linked record, a refusal while something is
overdue, a fee with half price from the eighth day, and a notice in two languages. The types of the hooks lie in the app. Limit 10 calls,
17 checks. File: `2026-12-30-subagent-tool-loans.jsonl`.

| Task | Model | checks | calls | note |
| --- | --- | --- | --- | --- |
| tool-loans | Sonnet, pass | 17/17 | 8 | |
| tool-loans | Haiku, pass | 17/17 | 10 | works, but does not compile strictly: a value of unknown type in `where` |

Both used `HookContext` without the types of the app: nothing over MCP says that they are there. Writing the replay found a mistake of
ours: `schema hooks` said that the hook of a transition writes its record with `ctx.records.update`, which always failed. It was mended
before the models ran.

**Acceptance run: bicycle repairs.** Sonnet got the words of a customer, the command line and the docs: a state that becomes a tick while
three repairs are in it, a shop for every old repair, rules that need code, the file of a till sent twice, a colleague who reads only
Turkish. About 38 shell calls in 15 minutes, no look at the browser. The records followed, notices, emails and history were in the
reader's language, the second file changed nothing. It left open:

- Refusals are English for everybody: the API, the command line, `ctx.fail` (one text). Names of roles too.
- `specdesk check` says ok to a hook with a wrong field; `tsc` finds it, after a link made by hand.
- The change took three applies; a new required field stops `db apply` with no word before in `db plan`.
- Emails cannot be seen without a mail server, reminders cannot be run for another day.
- No days in expressions (`today() + 60`), no `{customer.name}` in titles of notices.

These are steps 01 to 05 of phase 39. Mended after it: a database behind the spec is said in a line (it was 21 KB of SQL), MG010 names the
way, `render` speaks the language of `--user`, DV009 says that roles decide, the docs name `lang` of a new person.

## 2026-12-31 — Told in time (faz-39/06)

The replay of `tool-loans` works out the last day and the fee without code now: two fields that copy from the tool, `set: { due: lent_on
+ tool_days }` and a formula for the fee. Hooks are left for the refusal and the notice. File: `2026-12-31-subagent-told-in-time.jsonl`.

| Task | Model | checks | calls | note |
| --- | --- | --- | --- | --- |
| tool-loans | Haiku, pass | 17/17 | 8 | 10 calls in phase 38; the hooks compile against the fields of the app |
| hook-rule | Haiku, fail | 3/4 | 4 | the rule is right; it left `db_apply` to us, though `check` named it |

**Acceptance run: a music school lends instruments.** Sonnet got the words of a customer, the command line and the docs: a last day worked
out by itself, a surcharge at weekends, a reminder with the city of the student, a refusal in the language of the reader, and then a
renamed state with two new required fields. About 55 shell calls in 4 minutes, 15 to 20 of them needed; nothing was waited for and no
mail server was there. All wishes work, the change with one `db apply`. It left open:

- No weekday in expressions, no `$today` in counts: the surcharge and the refusal took a hook.
- A day that is worked out but may be promised otherwise takes a second field and `coalesce`.
- An email of an object is turned on from a screen only, no command does it.
- A role `admin` gives every role to the first person, who then gets the notices of all.
- `data` prints the refusal for programs first and the words for people after it.

Mended after it: an invitation from the command line is known to the People screen, a trial names records by their number and amounts with
two decimals, `Admin` is `Yönetici` in Turkish, `1 day before`, MG014 names the way in one go.

## 2026-12-31 — Less code for the usual (faz-40/05)

File: `2026-12-31-subagent-less-code.jsonl`.

| Task | Model | checks | calls | note |
| --- | --- | --- | --- | --- |
| tool-loans | Haiku, pass | 17/17 | 8 | as in phase 39 |
| hook-rule | Haiku, fail | 3/4 | 5 | the rule is right; `db_apply` left to us again. It wanted to try the rule, and `data` refused `dry_run` for an insert |
| hook-rule, again | Haiku, pass | 4/4 | 8 | after `dry_run` was mended, though it did not use it: it migrated and tried a real insert. One run each is few |

**Acceptance run: a catering kitchen.** Sonnet got the words of a customer, the command line and the docs: prices of lines worked out unless
typed, a deposit and a last day the same way, no Mondays, one confirmed order for a hall and a day, a surcharge at weekends, the whole
installation by commands, an import with mistakes in Turkish, and then a renamed object, an option split in two and a new least number of
seats. About 110 shell calls in 7 minutes. Everything works; one wish took a hook, one a way round. It left open:

- The history of a record is lost when its object is renamed, that of a field when the field is.
- A default in a line cannot name a field of the record (`portions` from `guests`): a hook.
- A new `min` that a record breaks stops `db apply` with the name of a constraint; an email that a change turns off is not told.
- `--move a.b:x=y,z=w` sets another field; whoever wants two moves needs two `--move`, and MG014 does not say so.
- No command copies a record; `--dry-run` and the history say of lines only how many there are.

These are steps 01 to 03 of phase 41. Mended after it: a confirmed order moved onto a taken day, or one opened again, is asked (it was a double
booking), `data` of the MCP tools tries an insert, an update and a transition with `dry_run`.

## 2026-12-31 — Times and days in rules (faz-42/01)

File: `2026-12-31-subagent-times.jsonl`. `tool-loans` with Haiku again, after hooks got `ctx.addDays`, `ctx.addMonths` and `ctx.daysBetween`:
pass, 17/17 checks in 9 calls. It used them for the due date and the days of the fee; before, its own calendar lent a drill until the year 3996.

## 2026-12-31 — To be relied on (faz-41/06)

File: `2026-12-31-subagent-relied-on.jsonl`.

| Task | Model | checks | calls | note |
| --- | --- | --- | --- | --- |
| tool-loans | Haiku, fail | 13/17 | 9 | it wrote a calendar of its own to add days, 719,468 of them too many: a loan due in the year 3996. Not tried before it stopped |
| hook-rule | Haiku, pass | 4/4 | 8 | migrated and tried by itself |

**Acceptance run: a veterinary clinic.** Sonnet got the words of a customer, the command line and the docs: animals with chips, visits with a
dose by weight, prices with a discount, no overlapping visits, stock that never goes below zero, vaccinations with reminders, notes only vets
see, four reports; then an object, two fields and an option with other names and a field that goes. About 80 calls in 6 minutes, two hooks
(the end of a visit, finishing it). Records, history, comments, emails that were on and old addresses came along with one `db apply`. Left open:

- An end time from a start and minutes, and rounding up, are no formulas; "a year later" is 365 days.
- `db plan` says nothing of saved lists that name a field that goes; a correction has no command; `data` wants an offset with a time and
  takes a user by email only; an import tells each mistake twice; the history of a line says its number, not what it is.
- A week by person has no hours; a copy takes measured values along.

These are steps 01 to 04 of phase 42. Mended after it: saved lists follow an option with another name; the command line knows old names.

## 2026-12-31 — Hours and people (faz-42/06)

File: `2026-12-31-subagent-hours-and-people.jsonl`; `seconds` has the wait before scoring in it, both tasks took 87 together.

| Task | Model | checks | calls | note |
| --- | --- | --- | --- | --- |
| tool-loans | Haiku, pass | 17/17 | 8 | days with `ctx.addDays` and `ctx.daysBetween`; not tried before it stopped |
| hook-rule | Haiku, pass | 4/4 | 6 | tried the refusal by itself |

**Acceptance run: a letting agency.** Sonnet got the words of a customer, the command line and the docs: flats, leases with a last day and a
deposit worked out, a rent due every month, payments in parts, a page for each landlord, viewings by agent; then an option and a field with
other names and a field that goes. About 140 commands in 7 minutes. Imports, sums, copies, hidden fields, the day by agent and the change
went without code; the saved list, the report email and the calendar address went on without the field that had gone. Code: leases that
start and end, the monthly rent, the fee. Left open:

- A job cannot run a transition, though the docs say so: the workflow was taken out for it.
- Second tries: reserved names of objects, a sum of sums, a formula with a comma in `{ }`, a filter by a linked name, a day as people type it.
- Reminders of days before the data came are never sent; waiting emails are counted but not listed; saved things need the API.

These are steps 01 to 03 of phase 43. Mended after it: names of people in calendar addresses, the end of an entry over midnight, the notes of
`serve` about emails and the clock of jobs, how the address of a week or a day is written.

## 2027-01-01 — Moving in and moving on (faz-43/05)

File: `2027-01-01-subagent-moving-in.jsonl`; `seconds` has the wait before scoring in it, both tasks took 99 together.

| Task | Model | checks | calls | note |
| --- | --- | --- | --- | --- |
| tool-loans | Haiku, pass | 17/17 | 7 | the fewest calls so far; not tried before it stopped |
| hook-rule | Haiku, pass | 4/4 | 8 | tried the refusal by itself; a data call before `db_apply` cost one |

**Acceptance run: a building contractor.** Sonnet got the words of a customer, the command line and the docs: sites with workers, day sheets
with hours and materials, extra orders two people approve, bills in parts with money held back, all of it under way since September; then a
field and a state with other names and a field that goes. About 190 commands in 9 minutes. Eight bills were due weeks ago: it saw who would
have been reminded, sent the reminders from a day it chose, and set up a shared list, a monthly report and a calendar address by command.
Code: what a worker costs a day, and the job that closes a paid bill. Left open:

- A column of a table cannot be read by some roles only: a foreman who fills in hours may not see the wage.
- Records that are under way come in as new: six sites had to be started and finished by hand, each as of its day.
- "Reload the page" on a command line; the label of a step is not taken; a dry run says "added"; an import says "skipped (not writable)" to a
  Turkish reader; a calendar of another role "is not there".
- A field that goes takes its lines of the history along, and `db plan` does not say how many records have a value in it; a report email
  cannot be seen before its first day.

These are steps 01 to 04 of phase 44. Mended after it: `data` took `1.250` for 1.25 without a word, where an import asks; the preview of an
email was not in the language it goes out in.

## 2027-01-01 — Work taken over halfway (faz-44/06)

File: `2027-01-01-subagent-work-under-way.jsonl`; `seconds` has the wait before scoring in it.

| Task | Model | checks | calls | note |
| --- | --- | --- | --- | --- |
| tool-loans | Haiku, pass | 17/17 | 8 | "hooks => void" was read as: not async; the guide says it now |
| hook-rule | Haiku, pass | 4/4 | 9 | the spec before the hook gave HK001 once |

**Acceptance run: a translation bureau.** Sonnet got the words of a customer, the command line and the docs: jobs with a line per translator,
what translators cost closed to the job managers, jobs under way since November, a translator who sees only their own work, emails in
three languages, and a field that goes later. About 250 commands in 12 minutes. All nine wishes were met and nobody saw a price they should not
have; one needed a hook (the price of a line that goes to another translator), one a detour. Lines became an object of their own, because a
rule about who sees a job cannot look into its table. Left open:

- Lines of a paid job can be changed, a job with lines can be deleted, and "not found" is said of a record the person sees.
- A copy either follows its source for ever, also in paid jobs, or not even its own link.
- An email may have German texts that never go out: it speaks Turkish and English only.
- An import is taken back by the API or the screen only; `4.200` words and a column `E-mail` need a hand; a report set up on the first of the
  month after five in the morning comes a month later.

These are steps 01 to 05 of phase 45. Mended after it: the preview of an email for an administrator, `render` with samples that broke a rule
of the app, a report email as on any day (`--at`).

## 2027-01-01 — phase 45 (faz-45/07)

Two tasks again with Haiku, in `2027-01-01-subagent-what-belongs-together.jsonl`:

| task | result | calls | remarks |
| --- | --- | --- | --- |
| tool-loans | 17 of 17 | 9 of 10 | the example of a transition does not say which key names its hook |
| hook-rule | 4 of 4 | 10 of 12 | the note that a `pattern` often does distracted; IN001 came only after the first write |

**Acceptance run: a tour operator.** Sonnet got the words of a customer, three files, the command line and the docs: bookings with their
travellers as one, invoices that are corrected, costs closed to some, guides who see their own tours, emails in the language of the customer, a
board and a report each Monday. About 300 commands in 12 minutes. All nine wishes were met; one needed a hook: a guide sees the travellers of
their tours, and the rule goes over the tour into its guides. Left open:

- A booking that was corrected, and its travellers, look live in lists and exports; `_current=true` is ignored there without a word.
- An import skips columns that contradict the record and says `ok`; it runs against a database whose schema is behind.
- Lowering the seats under those taken is told with the name of a database rule.

These are steps 01 to 04 of phase 46. Mended after it: `1.450` of a `decimal` was read as 1.45, and is asked about now; `data restore`; two hints.

## 2027-01-01 — phase 46 (faz-46/06)

Two tasks again with Haiku, in `2027-01-01-subagent-released.jsonl`:

| task | result | calls | remarks |
| --- | --- | --- | --- |
| tool-loans | 17 of 17 | 9 of 10 | HK001 for a hook that is not written yet reads as a failure, though the patch is in |
| hook-rule | 4 of 4 | 11 of 12 | `hook_write` wants `hooks/<name>.ts`, a bare name is refused; `explain` does not know codes of the app |

No acceptance run: a pilot with real work takes its place (D-407).

## 2027-01-02 — a page drawn by code (faz-48/01c)

**Acceptance run: the jetties of a marina.** Sonnet got the words of a customer, a small app, the command line and the docs, and no source or example:
a page drawn by code with the berths of each jetty, their live water depth and boats, a panel with the next step of a stay and a new booking, in two
languages, light and dark, on a phone. 23 calls, 118,000 tokens, under 4 minutes; `check` clean and the page worked in a browser. Mended after it:

- `data()` read one object only, so the text form needed a hook that copied the boats onto the berths. It reads others in `also` now; the same page
  without the hook says the same.
- A list given by `data()` was called `unknown object 'undefined'`; the message shows the form now.
- Not in the docs: the fields of `data.signals`; that sample records leave `readonly` fields empty and run no hooks.
- Left open: an empty text among the `sample` values is refused without naming which one.

## 2027-01-02 — routes of the app's own (faz-48/02a)

**From the docs alone: a boat rental with a route that reads and one that writes.** Sonnet, 14 calls, about 2 minutes: both worked at a server.
Mended after it: a wrong method or name was answered as an object nobody meant; it says now how the route is asked. The docs and `schema routes` say
that `readonly` fields need `ctx.fullAccess`.

## 2027-01-02 — routes from a page and the command line (faz-48/02b)

**From the docs alone: the counter of a boat rental.** Sonnet, 11 calls, under 2 minutes: two routes, a page whose component asks one and calls the
other, both tried with `specdesk route`, the page read with `render --text`. The view was not run in a browser. Mended in the docs after it: how a
test clicks and waits, that page filters reach `asks`, `default: today`, where the forms of `ctx.records.list` are shown.

## 2027-01-02 — a route that asks another server (faz-48/02c)

**From the docs alone: a bicycle shop that reads and stores the price of its supplier.** Sonnet, 7 calls, no wrong attempt: both routes tried with given
answers, an unknown article and a late supplier. Its types were not compiled and no real server was asked. Mended in the docs after it: two routes may share
one `ask`, and the type of what is thrown.
