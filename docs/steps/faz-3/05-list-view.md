# Phase 3 / 05 — List view

**Goal:** A fast, keyboard-friendly list for any object.

**Tasks**
- TanStack Table + TanStack Query over the list view model; columns from D-043 defaults.
- Sort by header, filter bar producing the query language (field, operator, value by type), paging with total; state in the URL.
- Loading skeleton, empty state with "create" action, error state with the API error lines.
- Keyboard: arrows move the row focus, Enter opens, `n` creates; row selection checkbox (bulk actions are Phase 4).
- Column values formatted by the view model (money, select badges, link titles).

**Done when:** jsdom tests (sort, filter, paging, states, keyboard); text render of the same list matches; push.

**Out of scope:** Saved filters, bulk actions, column customization (Phase 4).
