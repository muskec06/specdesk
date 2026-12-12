# Phase 4 / 08 — Custom pages from blocks

**Goal:** Compose pages without code from the same blocks.

**Tasks**
- `page` type in `_app.yaml`: blocks markdown text (safe subset), kpi, chart, list, links/buttons (navigate, open new form with pre-fill).
- Pages in the menu and palette; per-block roles (hidden when the user cannot read the object).
- Text render of pages; block errors shown in place, not as a page failure.

**Done when:** jsdom tests and goldens for a purchasing home page; push.

**Out of scope:** Custom React components, hook-driven blocks (Phase 5).
