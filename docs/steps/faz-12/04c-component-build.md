# Phase 12 / 04c — Component build, scaffold and docs

**Goal:** App components run in the served UI.

**Tasks**
- Bundle `components/*.tsx` with Vite at `serve` start and in `specdesk build`, sharing the
  UI's React; the UI loads the bundle and registers the views.
- `specdesk scaffold component <name>` writes both files.
- Docs page with one worked example; a browser smoke test in the nightly e2e.

**Done when:** the example component renders in a served app; push.

**Out of scope:** a component marketplace, components from other origins at run time.
