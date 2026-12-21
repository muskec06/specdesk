# Phase 16 / 03a — Personal list views: platform, API, list model

**Goal:** A saved filter can keep a list's columns and density, and each user has a default.

**Tasks**
- Platform schema 11: saved filter `columns` (field, width) and `density`; per-user default
  in `sd_core.list_defaults` (own or shared filter).
- API: columns and density on create/update; `POST /_views/filters/:id/default`,
  `DELETE /_views/default?object=`; OpenAPI; docs.
- List model: the default applies to a list without a query; a matching filter applies its
  columns, widths and density; columns the spec dropped are left out with a notice.
- Text render: `(default)` mark, density, the dropped-columns notice.

**Done when:** tests for saving, sharing, defaults, dropped columns and the render pass.

**Out of scope:** the column chooser and view buttons (03b).
