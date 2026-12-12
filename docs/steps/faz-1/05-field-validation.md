# Phase 1 / 05 — Field validation and defaults

**Goal:** The data layer refuses invalid values with short, positioned errors.

**Tasks**
- `validateRecord(object, input, mode)`: required, type, min/max, max_length, `format`, select options, decimal scale.
- Link check: target exists in the same tenant; table `required: true` means at least one row.
- Defaults: literals, `today`, `now` (UTC); readonly and computed fields cannot be set by input.
- Errors: `object.field CODE message` (+ child row index), codes `DV001…` with hints, in a catalog like `CODES`.
- Wire into insert/update of the CRUD service.

**Done when:** Table-driven tests for each rule; push.

**Out of scope:** Computed field evaluation (Phase 5), permissions.
