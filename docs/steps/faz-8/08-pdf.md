# Phase 8 / 08 — PDF output

**Goal:** A print format downloads as a PDF from the server, also for agents and hooks.

**Tasks**
- Choose and record the PDF approach in DECISIONS.md (headless Chromium on the print page vs a pure-JS layout library); check the license (D-007) and image size; keep it optional for installs without a browser.
- API `GET /api/v1/<object>/<id>/pdf/<view>`; CLI `specdesk print <dir> <object> <id> [--view] --out file.pdf`.
- Hooks can attach the PDF to a record (an `attachment` field) through a small helper.
- Tests: PDF starts with `%PDF`, page count for a long child table, permission refused.

**Done when:** tests green in the container and in CI; push.

**Out of scope:** Digital signatures, email sending.
