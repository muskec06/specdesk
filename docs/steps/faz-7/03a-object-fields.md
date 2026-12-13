# Phase 7 / 03a — Object editor: field table

**Goal:** Edit an object's fields in the browser; the result is the same YAML an agent would write.

**Tasks**
- Field table for `objects/<name>.yaml`, read from the file text (not the server's loaded model): name, type, label (current language), required, unique, default.
- Edit those properties, add a field (name + type), remove a field; edits collect as `spec_patch` ops.
- Check runs the patch with `dry_run`; messages show next to the field whose lines they point at; Save writes with the file tag as `base` (409 → reload notice).
- Text dump of the editor under `render --text /studio/object/<name>`.

**Done when:** Tests: ops for edits, inline messages, save and conflict in the UI, YAML golden keeps comments and order; push.

**Out of scope:** Per-type settings, rename, reorder, new object (03b).
