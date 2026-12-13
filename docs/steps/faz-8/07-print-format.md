# Phase 8 / 07 — Print formats

**Goal:** A record prints as a clean document (an order, a request) defined in the spec.

**Tasks**
- View type `print` per object: header block (company name and logo from app.yaml, title, key fields), sections of fields, child table with chosen columns, totals block, footer text; labels in the print language.
- Default print format when none is defined (title, fields, child tables).
- Print page `/<object>/<id>/print/<view>` with print CSS (A4/Letter, margins, page breaks in long tables); "Print" in the form's actions.
- `render --text` of a print view; checker codes for unknown fields and columns.
- Example: purchase order print format in examples/purchasing.

**Done when:** render golden and UI tests green; ui-smoke screenshots a print page; push.

**Out of scope:** PDF files (08), custom HTML templates.
