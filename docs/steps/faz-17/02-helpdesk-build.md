# Phase 17 / 02 — An agent builds a helpdesk

**Goal:** A third reference app, built from a brief by an agent, shows what the platform still lacks.

**Tasks**
- Brief in packages/evals/builds/helpdesk.yaml (as inventory.yaml): customers, contacts,
  tickets with a workflow, priority and due time, categories, knowledge articles; requester,
  agent and lead roles; a board, a queue view, a dashboard and a report.
- A Sonnet subagent builds it through the MCP tools only; result and calls in
  packages/evals/results.
- List every gap, workaround and wasted call in the handoff note, ordered by cost.

**Done when:** the acceptance checks pass or each failure has a named cause; gap list written.

**Out of scope:** fixing the gaps (04); replies to customers by email.
