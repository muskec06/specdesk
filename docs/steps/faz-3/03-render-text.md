# Phase 3 / 03 — `specdesk render --text`

**Goal:** Every screen can be printed as text without a browser (CLAUDE.md, D-006, D-044).

**Tasks**
- Text renderer for list and form view models (format in D-044): header line, table with aligned columns, field lines, errors, actions.
- `specdesk render --text <dir> <route> [--pglite <path> | --seed] [--as <role>] [--lang tr|en]`; routes `/<object>`, `/<object>/<id>`, `/<object>/new`; query string on list routes.
- `--seed` loads the example seed into an in-memory database so agents can look at screens without setup.
- Golden tests for purchasing list and form screens.

**Done when:** Goldens green; output of a list page fits ~40 lines; push.

**Out of scope:** Kanban, dashboards (Phase 4).
