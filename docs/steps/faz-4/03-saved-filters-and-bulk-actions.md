# Phase 4 / 03 — Saved filters and bulk actions

**Goal:** Users keep their filters; selected rows can be changed together.

**Tasks**
- Platform table sd_core.saved_filters (tenant, user, object, name, query, shared flag); API `/_views/filters` CRUD; permission: own + shared read.
- Filter bar: save current query, pick saved filter, share with tenant (role-checked).
- Bulk actions on list selection: delete, set field value (select/bool/link/date) — one request per row through the record service, per-row results (`n done, m failed` + error lines).
- OpenAPI updated; text render shows saved filters in the list header line.

**Done when:** API tests for saved filters (own/shared/tenant isolation); jsdom tests for save/apply and bulk set/delete with partial failure; push.

**Out of scope:** Workflow-aware bulk actions (Phase 5).
