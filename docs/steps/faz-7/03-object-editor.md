# Phase 7 / 03 — Object editor

**Goal:** Edit an object's fields in the browser; the result is the same YAML an agent would write.

**Tasks**
- Field table: name, type, label, required, unique, default; per-type settings (select options, link target and filter, min/max, decimals, computed expression, fetch).
- Add, rename (with a warning that data moves only through a migration), reorder and remove fields; new object from the same compact form as `scaffold object`.
- Every change is a `patch` call with `dry_run` first; check messages show inline next to the field they point at; Save writes.
- Comments and key order in the YAML survive (golden test of the written file).

**Done when:** Editing a purchasing object in tests produces the expected YAML diff; text dump of the editor; push.

**Out of scope:** Views, permissions, workflows (04, 06).
