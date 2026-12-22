# Phase 17 / 04b — Row and field permissions

**Goal:** Gap 3 of examples/helpdesk/README.md.

**Tasks**
- Permissions by row value (a filter beside `only: own`) in every read path: get, list, search,
  aggregate, timeline, live, files, proposals.
- Field permissions: fields a role cannot read or cannot write, applied in the same paths,
  exports, history and forms.
- Split when it does not fit one session; a security step needs a test per path.

**Done when:** helpdesk drops `published_article` and `ticket_note`; no path leaks a hidden field or row.

**Out of scope:** permissions by expression over linked records.
