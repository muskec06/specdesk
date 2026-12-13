# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-6/08-faz-7-plani
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-13 Phase 6 interim 2](reports/2026-12-13-faz-6-ara-2.md)
**Completed phases:** 0, 1, 2, 3, 4, 5

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | done |
| 4 | View language (kanban, master-detail, dashboard, custom page) | done |
| 5 | Business logic (hooks, workflow, computed fields) | done |
| 6 | Agent tooling (MCP, scaffold, eval) | active |
| 7 | Low-code studio | pending |
| 8 | Reports, print, files, i18n | pending |
| 9 | Productization (Docker, docs, demo) | pending |

## Phase 6 — Agent tooling

| Step | Status | Commit |
| --- | --- | --- |
| [01-mcp-read](steps/faz-6/01-mcp-read.md) | done | 9753e44 |
| [02a-mcp-spec-write](steps/faz-6/02a-mcp-spec-write.md) | done | 0dcf478 |
| [02b-mcp-data](steps/faz-6/02b-mcp-data.md) | done | c544066 |
| [03a-scaffold-cli](steps/faz-6/03a-scaffold-cli.md) | done | 85c0dc7 |
| [03b-scaffold-mcp](steps/faz-6/03b-scaffold-mcp.md) | done | 95b2953 |
| [04-agent-guide](steps/faz-6/04-agent-guide.md) | done | b61053f |
| [05-eval-harness](steps/faz-6/05-eval-harness.md) | done | 16d7d1f |
| [06-eval-tasks](steps/faz-6/06-eval-tasks.md) | done | 46df5a7 |
| [07-eval-baseline](steps/faz-6/07-eval-baseline.md) | done | 387cd60 |
| [08-faz-7-plani](steps/faz-6/08-faz-7-plani.md) | pending | |

## Latest handoff notes

### 07-eval-baseline — done (387cd60)
- Has: packages/evals/src/agent-cli.ts (prepare/tools/call/score shell bridge); packages/evals/results/ (JSONL + README table)
- Baseline (Sonnet subagents): round 1 7/8, 90 calls, 36 tool errors; after fixes 8/8, 67 calls, 12 errors, median 7.3k tokens
- Fixes: spec_patch `list.-` append + change log; object delete drops view/menu; sample links meet filters; VW007 multi-key message
- Next step uses: packages/evals/results/README.md numbers for the phase report
- Run: node packages/evals/dist/agent-cli.js prepare <task> <wd>, then call/score
- Decision: D-090 (internal Sonnet now, OpenRouter via modelAdapter later)
- Open: 1 run per task (not 3); DECISIONS.md is over 60 lines (archive in 08)

### 06-eval-tasks — done (46df5a7)
- Has: packages/evals/tasks (8 tasks + replays: add-field, filter-view, dashboard-kpi, hook-rule, first-object, computed-total, workflow-notify, workshop-app); TaskResult.byTool/errors; cli toolText (relative paths), spec_write delete, render sample fallback, scaffold app currency
- Measured (replay, one-pass estimate): 1.8k–2.3k tokens per task, 2–10 calls; tool output 0.2–1.3 KB per task; fixed context guide 3.1 KB + tools/list 4.5 KB
- Next step uses: `modelAdapter(client: ModelClient)` + `runTask(task, adapter, {repoRoot})`; needs a provider (user decision)
- Run: pnpm -s evals
- Decision: D-089
- Open: faz-6/07 blocked on the user's model provider/budget decision

### 05-eval-harness — done (16d7d1f)
- Has: packages/evals (task.ts parseTask/loadTasks, harness.ts runTask/formatResults/LimitReached, replay.ts replayAdapter, model.ts modelAdapter/ModelClient, main.ts); tasks add-field, first-object (+ .replay.yaml); `pnpm evals`
- Next step uses: add tasks as packages/evals/tasks/<name>.yaml + .replay.yaml; harness.test.ts runs every task with its replay in CI; TaskResult.outputBytes for noisy outputs
- Measured: add-field ~1974 tokens / 4 calls, first-object ~1780 tokens / 2 calls (replay, one-pass estimate)
- Run: pnpm -s evals (or npx vitest run --project node packages/evals)
- Decision: D-088
- Open: replay token numbers are a lower bound (no re-reading per turn); real numbers need faz-6/07

## Tried and dropped
- (none)
