# Phase 14 / 01 — Release notes and version 0.2.0

**Goal:** The work of Phases 10–13 is described and versioned as one release candidate.

**Tasks**
- CHANGELOG `0.2.0` section from docs/history/faz-10..13 (features, settings, breaking changes, platform schema 2 → 7, upgrade notes); "Unreleased" folds into it.
- Version 0.2.0 in every package.json; `specdesk --version`, the image label and the docs site show it.
- A test that the CHANGELOG lists every PLATFORM_SCHEMA_VERSION and every setting in the deploy table.

**Done when:** version and notes agree in a test; push (no tag).

**Out of scope:** Tagging or publishing (needs the user's decision).
