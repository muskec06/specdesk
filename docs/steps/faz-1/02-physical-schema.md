# Phase 1 / 02 — Spec → physical schema

**Goal:** Turn the canonical `SpecModel` into a physical schema model and DDL (D-019).

**Tasks**
- packages/core/src/schema: `toPhysical(model): PhysicalSchema` (tables, columns, types, nullability, defaults, CHECKs, FKs, indexes).
- Type mapping per D-019; system columns per D-018 (`id`, `tenant_id`, `record_name`, `created_at/by`, `updated_at/by`, `version`; child tables add `parent_id`, `idx`).
- One PostgreSQL schema per app (`app_<app>`); child table `<object>__<field>`.
- `toDdl(physical): string[]` — deterministic CREATE statements; golden SQL test for examples/purchasing.
- Spec additions: `record_name` reserved; app `currency` (ISO 4217), required when the app has money fields (SD043); SD042 when `<object>__<field>` exceeds 63 characters.
- Apply the DDL on PGlite in a test (tables exist, FKs valid).

**Done when:** Golden DDL matches; DDL applies on PGlite; push.

**Out of scope:** Diff/migration of an existing database; CRUD.
