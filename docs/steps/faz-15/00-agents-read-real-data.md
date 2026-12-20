# Phase 15 / 00 — Agents only read real data

**Goal:** An agent never changes records in a real database by itself (user decision,
2026-12-20). Building apps on its own PGlite database stays as it is.

**Tasks**
- MCP `data` on a real database (`DATABASE_URL`, no `--pglite`): `list` and `get` only;
  insert, update, transition and import (dry run too) are refused before connecting, with a hint.
- Tool description, MCP reference and agent docs say so; the tools-list budget holds.
- D-176; 15/05 rewritten as approved proposals.

**Done when:** a test shows each write refused on a real database; docs; push.

**Out of scope:** Proposals and the approval flow (15/05); API keys used by agents over HTTP (15/05).
