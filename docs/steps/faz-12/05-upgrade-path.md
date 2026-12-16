# Phase 12 / 05 — Upgrade path between releases

**Goal:** A database made by an older release upgrades safely to the new one.

**Tasks**
- `specdesk upgrade --check`: platform schema version, pending app migrations, destructive changes, with a backup reminder.
- A fixture database from the v0.1 platform schema (version 1) upgraded to the current one in a test; every PLATFORM_SCHEMA_VERSION bump keeps that test green.
- Release notes section "Upgrading" in the docs; CHANGELOG with the platform schema versions.

**Done when:** the old fixture upgrades in a test; `upgrade --check` reports it; docs; push.

**Out of scope:** Downgrades.
