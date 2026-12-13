# Phase 7 / 02 — Studio shell

**Goal:** A `/studio` area in the web app that lists objects, views, pages and the check results.

**Tasks**
- Route `/studio` (admin only, shown only when the server runs with `--studio`): left list of objects/views/pages from the model; main area placeholder per item.
- Check panel: diagnostics from `GET check`, grouped by file, each with code, message and hint; clicking one opens its item.
- `render --text` dumps `/studio` and the check panel (text dump first, as for other screens).
- i18n TR + EN for every studio string.

**Done when:** UI tests on the text dump and component tests; push.

**Out of scope:** Editing (03+).
