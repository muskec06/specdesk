# Phase 4 / 01 — View spec format and loader

**Goal:** Views become data: `views/*.yaml` is loaded, checked and summarized like objects.

**Tasks**
- Zod schema for `views/<object>.yaml` (`object:` + named `views:`) and `views/_app.yaml` (`menu`, `pages`) per D-052; types list, form, kanban, calendar, master_detail (object views) and dashboard, page (app pages).
- Canonical model gains `views`; `specdesk check` reports VW001… with `file:line code message` + hint (unknown field, wrong type for group_by/date field, unknown view type, duplicate name).
- `specdesk schema`/explain lists view types and keys in a few lines; canonical golden updated.
- examples/purchasing gets views for purchase_order (list, form, board) and _app.yaml (menu).

**Done when:** Loader + check tests for every VW code; schema summary size stays under its limit; push.

**Out of scope:** Rendering any view (02+).
