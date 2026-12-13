# Phase 7 / 08 — YAML source view and agent sync

**Goal:** People and agents can edit the same app at the same time without losing work.

**Tasks**
- Source tab per file: plain textarea or a small MIT/BSD editor (check license, D-007) with line-located check messages.
- File watch: when a file changes on disk (agent, git), the studio reloads it; unsaved edits on the same file show a conflict choice (keep mine / take theirs).
- MCP write tools and the studio share the version tag, so an agent's write after a studio read is detected too.

**Done when:** Tests: an MCP write during a studio edit raises the conflict; source edit round trip; push.

**Out of scope:** Real-time multi-user editing.
