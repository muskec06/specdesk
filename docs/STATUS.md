# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-9/09
**Report counter:** 14 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-15-faz-9-ara-3.md](reports/2026-12-15-faz-9-ara-3.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8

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
| 9 | Productization (Docker, docs, demo, packages) | active |

## Phase 9 — Productization (Docker, docs, demo, packages)

| Step | Status | Commit |
| --- | --- | --- |
| [01-docker-image](steps/faz-9/01-docker-image.md) | done | 74967a9 |
| [02-production-config](steps/faz-9/02-production-config.md) | done | 1f8b5c1 |
| [03-backup-and-upgrade](steps/faz-9/03-backup-and-upgrade.md) | done | 713b291 |
| [04a-docs-site](steps/faz-9/04a-docs-site.md) | done | b6eef02 |
| [04b-docs-reference](steps/faz-9/04b-docs-reference.md) | done | 0fea1d5 |
| [05a-demo-mode](steps/faz-9/05a-demo-mode.md) | done | 1334f48 |
| [05b-demo-ui-and-recipe](steps/faz-9/05b-demo-ui-and-recipe.md) | done | cb53c19 |
| [06a-app-packages](steps/faz-9/06a-app-packages.md) | done | 5a3f7b2 |
| [06b-package-cli](steps/faz-9/06b-package-cli.md) | done | 4419e6d |
| [06c-standard-packages](steps/faz-9/06c-standard-packages.md) | done | 286dc02 |
| [07-performance](steps/faz-9/07-performance.md) | done | 4901581 |
| [08a-agent-eval-rerun](steps/faz-9/08a-agent-eval-rerun.md) | done | 846fee2 |
| [08b-second-reference-app](steps/faz-9/08b-second-reference-app.md) | done | 729bb99 |
| [08c-phase-9-e2e](steps/faz-9/08c-phase-9-e2e.md) | done | fd5efae |
| [09-release-and-hosting](steps/faz-9/09-release-and-hosting.md) | pending | |

## Latest handoff notes

### 08c-phase-9-e2e — done (fd5efae)
- What exists: scripts/e2e-check.sh + scripts/e2e-ui.mjs (nightly job `e2e`, screenshots in e2e-out/); packages/cli/src/tutorial.test.ts runs docs/site/first-app.md block by block.
- Nightly run 49561738256 green: e2e, ui-smoke, bench (GitHub runner: list p95 23 ms, report 50 ms, FCP 120 ms), postgres.
- Fixed: `--pglite a/b` creates missing parent folders (the tutorial's `.data/library` failed).
- Note: the sign-in card has a heading; browser scripts wait for the sign-in button to go.
- Run: `scripts/e2e-check.sh` (needs Docker and the specdesk:dev image).
- Decision: D-131.

### 08b-second-reference-app — done (729bb99)
- What exists: examples/inventory (warehouse, item, stock_move with lines + workflow + hook, 2 reports, dashboard, contacts package); packages/cli/src/inventory.test.ts (check, 4 goldens in fixtures/render-inventory, db test); agent-cli accepts a task file (packages/evals/builds/inventory.yaml).
- Build: 32 calls, 7 tool errors, 22.3k tokens, 104 s; log and gap list in examples/inventory/README.md.
- Fixed: new form shows the workflow's initial state; hook_write no longer prints ExperimentalWarning.
- Next phase (from the gap list): reports over child rows and signed measures; links by title/unique field in data tools; transition without version; report views in the menu; exclusive min.
- Decision: D-130.

### 08a-agent-eval-rerun — done (846fee2)
- What exists: `agent-cli brief <wd>` and `score --round n`; results packages/evals/results/2026-12-15-sonnet-subagent.jsonl + README table.
- Result: 12 tasks x 3, 36/36 pass, 307 calls, 39 tool errors, median 7.8k tokens (max 10.7k).
- Fixes: spec_write names dropped keys (studio-extend lost the overview page 2/3); spec_patch "did you mean 'views.list.columns.-'"; SD010 synonyms target->to.
- Run: subagent prompt in README; tokens = transcript context growth + output.
- Decision: D-129. Report: reports/2026-12-15-faz-9-ara-3.md.
- Open: OpenRouter models untested; the guide's token share now counts (~1k).

## Tried and dropped
- (none)
