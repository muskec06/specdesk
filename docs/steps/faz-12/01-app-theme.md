# Phase 12 / 01 — App theme in the spec

**Goal:** An app looks like its company: colors, shape, type and logo come from app.yaml, not from CSS edits.

**Tasks**
- `theme:` in app.yaml: `accent` (hex or a named preset), `neutral` (gray, slate, stone, zinc), `radius` (none, small, medium, large), `density` (compact, comfortable), `font` (system, inter, serif, mono; bundled or system fonts only), `logo` (image under assets/, also used in the sidebar and login page).
- The UI turns the theme into the `--sd-*` tokens for light and dark mode; dark steps are derived and checked, not a plain inversion.
- Validation (new TH codes): unknown keys, bad colors, and text/accent contrast below WCAG AA with a one-line hint naming a passing step.
- `render --text /` prints a one-line theme summary; `specdesk schema` documents `theme` within its byte budget (raise it with a note if needed).
- Studio: theme fields in the app editor with a live preview.

**Done when:** two example apps with different themes render with their own tokens (UI test reads the CSS variables); a low-contrast accent fails `check`; docs page "Theme"; push.

**Out of scope:** Per-tenant themes, arbitrary CSS, uploaded font files.
