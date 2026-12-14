# Phase 9 / 04a — Documentation site

**Goal:** A static docs site people can read and agents can fetch.

**Tasks**
- Choose the generator (a small own builder over markdown, or a permissive-licensed tool); record it in DECISIONS.md with the license check (D-007).
- `docs/site/` content: introduction, install (Docker and from source), first app tutorial (scaffold → check → serve → studio), concepts (spec, views, workflow, hooks, permissions).
- `pnpm docs:build` writes `docs-dist/`; links are checked in the build; CI builds it and keeps it as an artifact.

**Done when:** docs build in CI without broken links; push.

**Out of scope:** Hosting (asked in 09), reference pages (04b).
