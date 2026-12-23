# Phase 20 / 05b — Pickers instead of typed text

**Goal:** Nobody has to know the text form of a setting to change it in the studio.

**Tasks**

- A field's `read` and `write` roles are ticked (`RolePicks`), as are other lists of roles still typed as `a|b`.
- The options of a select: add, rename, remove and move in their table; the default is picked from them.
- `search` and other lists of fields are picked; the report's sort uses `SortEditor`.
- An editor for the `measures` of charts and reports and for `sum:` texts: function, field, label.
- Total UI code stays under 340 KB.

**Done when:** no studio input asks for roles, fields, options or a measure as text (the source tab keeps it);
`scripts/ui-studio.mjs` still passes with at most 85 actions.

**Out of scope:** the expression language itself; patterns such as record numbers.
