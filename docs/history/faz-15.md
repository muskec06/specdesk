# Phase 15 — history

Older handoff notes of Phase 15 (moved from STATUS.md).

### faz-15/00-agents-read-real-data — done (c987e19)
- Has: cli mcp-data.ts dataCall refuses non-read ops without --pglite (message "data <op> is off on a real database"); test in mcp-data.test.ts; reference-mcp header; 15/05 rewritten as agent proposals
- Next step uses: core platform/schema.ts (PLATFORM_SCHEMA_VERSION 7 → 8), data/audit.ts, notify (inbox, outbox), server routes, ui record form
- Run: npx vitest run packages/cli/src/mcp-data.test.ts
- Decision: D-176 (user: agents never change real data unapproved; proposals in 15/05)
- Open: agents using API keys over HTTP can still write until 15/05 adds agent keys
