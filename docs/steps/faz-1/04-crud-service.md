# Phase 1 / 04 — CRUD service

**Goal:** Create, read, update, delete and list records of any spec object, child rows included.

**Tasks**
- packages/core/src/data: `createRecordService(db, model)` → `insert`, `get`, `update`, `remove`, `list`.
- Every call takes a context `{ tenantId, userId }`; every query filters by `tenant_id` (D-020).
- Ids are UUIDv7 generated in the app; `version` increments on update; `update` with a stale version fails (optimistic locking).
- Child tables: saved and loaded with the parent document (replace-all rows with stable `idx`).
- `list`: simple equality filters, one sort field, limit/offset; returns rows and total count.
- Soft delete via `deleted_at`; `remove` hides the record from get/list.

**Done when:** CRUD tests on PGlite for examples/purchasing objects, tenant isolation test; push.

**Out of scope:** Field validation (05), naming series (06), filter language (Phase 2), permissions.
