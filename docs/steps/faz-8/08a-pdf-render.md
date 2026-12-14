# Phase 8 / 08a — PDF renderer and CLI

**Goal:** A print format becomes a PDF file without a browser.

**Tasks**
- Choose and record the PDF approach in DECISIONS.md; check licenses (D-007) and install size.
- `printPdf(vm, opts)` in `@specdesk/ui/node`: company block with logo (PNG/JPEG/SVG), title, header, sections, child tables with repeated headers across pages, totals, footer, page numbers; A4/Letter; Unicode text (Turkish).
- CLI `specdesk print <dir> <object> <id|@n> [--view <v>] --out <file.pdf> [--lang] [--paper]` (sample data, or `--pglite --user` like `render`).
- Tests: output starts with `%PDF`, a long child table spans several pages, Turkish text, unknown view refused.

**Done when:** tests green; push.

**Out of scope:** HTTP API and hook helper (08b), digital signatures, email.
