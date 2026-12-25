# Phase 25 / 03a — An app from a sheet

**Goal:** Whoever keeps a list in a sheet starts their app from it, in the command line and with an agent.

**Tasks**

- `specdesk scaffold app|object <dir> --from <file>` (CSV or Excel, one object per sheet): fields with type, options, required and unique proposed from the columns; `--dry-run` shows them first; it ends with the commands that import the rows.
- Columns that repeat values of another sheet, or are called like an object of the app, are proposed as links; dates and amounts in Turkish and English writing are recognised, and the import reads what was proposed.
- The same through MCP (`from`, and `import` with a file), only for files in the app's folder; an eval task.

**Done when:** two sheets become an app with a link and all rows; the eval task passes with its replay.

**Out of scope:** the studio (03b); formulas of the sheet; guesses by a language model.
