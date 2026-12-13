# specdesk progress report — 2026-12-13 — Phase 6 phase end

## Summary
Phase 6 is finished. Agents now build and change apps through MCP: 12 tools, scaffold, a 3 KB guide and an 8-task eval set. In the first real-model baseline, Sonnet subagents solved 7/8 tasks. We fixed the three main failure causes in the tools and then got 8/8, with 26% fewer calls and a third of the tool errors. The most important finding: after the fixes, tool output and messages cost more than the spec language itself.

## Completed steps (this period)
| Step | Commit | One sentence |
| --- | --- | --- |
| 06-eval-tasks | 46df5a7 | 8 tasks with replays; outputs use relative paths; delete through spec_write |
| 07-eval-baseline | 387cd60 | CLI bridge for subagents; baseline with Sonnet; 3 tool fixes; results under packages/evals/results |
| 08-faz-7-plani | (this commit) | Phase 7 step files, Phase 6 history, this report |

## Metrics
| Metric | Value | Previous | Target |
| --- | --- | --- | --- |
| Tests / status | 446 / green | 406 / green | green |
| Agent eval: success rate (Sonnet, 8 tasks) | 8/8 after fixes (7/8 before) | – | ≥ 7/8 |
| Agent eval: median tokens per task | 7.3k (5.8k–10.5k) | – | < 10k |
| Agent eval: calls / tool errors (8 tasks) | 67 / 12 | 90 / 36 (round 1) | fewer |
| 5-object app (workshop-app) | pass, 19 calls, 10.5k tokens | 23 calls, 13.4k | pass with no hand fixes |
| Fixed agent context: guide / tools/list | 3.1 KB / 4.5 KB | – | < 4 KB / < 4.5 KB |
| `specdesk check examples/purchasing` | 1.15 s (pnpm wrapper) | 0.68 s | < 2 s |

Tokens are the growth of the agent's own context plus its output; the fixed Claude Code system prompt is not counted. Each task ran once per round.

## New decisions
- D-082 … D-089: MCP read and write tools, data tools, scaffold, agent guide, eval harness and task set.
- D-090: the baseline uses Sonnet subagents through a shell bridge; OpenRouter comes later through modelAdapter.

## Risks and open questions
- One run per task is noisy. When OpenRouter comes, use 3 runs per task with several models.
- Agents still write dashboard block settings beside the block kind; the VW007 message is now clearer.
- A workflow status field must be readonly (WF006), and an agent learns this one error later than it should. The scaffold workflow already sets it.
- DECISIONS.md is about 95 lines. Only changed decisions are archived, so it stays long.

## Next
- faz-7/01 studio API, 02 studio shell, 03 object editor, 04 view editor with live preview.
- Needed from the user: when to try OpenRouter, and with which models and budget. Until then the internal model is used.
