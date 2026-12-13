# Phase 8 / 01 — File storage

**Goal:** `attachment` fields hold real files, stored per tenant, with limits from the spec.

**Tasks**
- Spec: `attachment` fields take `accept` (MIME or extension list) and `max_size` (e.g. `5MB`); the checker validates both (new FL codes).
- Storage driver interface in core (`put/get/delete` by key) with a local-disk driver (`--files <dir>`, default `<pglite dir>/files` or `./files`); keys are `<tenant>/<object>/<uuid>`.
- API: `POST /api/v1/<object>/<id>/files/<field>` (multipart, permission = record update), `GET …/files/<field>` (download, permission = record read); the field stores `{key, name, size, type}`.
- Size and type limits enforced on upload with short located errors; removing a record or replacing a file deletes the old blob.
- Tests with Fastify inject: upload, download, wrong type, too large, other tenant refused, permission refused.

**Done when:** API tests green; `pnpm specdesk check` reports bad `accept`/`max_size`; push.

**Out of scope:** UI (02), S3 or other remote drivers (a later driver, same interface).
