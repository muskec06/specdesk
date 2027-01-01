# Phase 46 / 01 — What was replaced

**Goal:** a corrected record and its parts are never taken for live ones.

**Tasks**

- Lists, related records and their counts leave them out or mark them, the same way in each place; a related list never says 8 over 5 rows.
- An export has a column that says which record took the place (`replaced_by`), and `_current=true` works at the corrected object itself, in views and in exports, or is refused; it is never ignored.

**Done when:** the sum of an export of bookings is the sum of the report.

**Out of scope:** removing replaced records.
