# Phase 4 / 05 — Master-detail and related lists

**Goal:** See a record with the records that link to it.

**Tasks**
- `master_detail` view: list on the left, form on the right (`/<object>/views/<name>/<id>`), keyboard moves keep the form in sync.
- Related lists on forms: `related: [{object, link_field, columns, sort}]` in the form view; create from a related list pre-fills the link.
- Link filters on link fields (`filter:` in the object spec, query language) used by the picker — gap from PROJECT.md.
- Text render: related lists after the form fields.

**Done when:** jsdom tests for master-detail navigation, related list create with pre-fill and link filter in the picker; goldens; push.

**Out of scope:** Nested editing of related records inside the form.
