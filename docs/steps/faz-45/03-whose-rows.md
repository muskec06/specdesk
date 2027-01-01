# Phase 45 / 03 — Whose rows

**Goal:** somebody sees the records they have a row in.

**Tasks**

- The `where` of a permission may go through a table: `lines.translator.user=$user`, in lists, reports, search, links and live events.
- What of the other rows is shown is said in the spec: all, or their own only.
- A link to a record somebody may not read shows a dash, not the first figures of its id.

**Done when:** a translator sees the jobs they have a line in, lines being a table.

**Out of scope:** filters over tables in two steps.
