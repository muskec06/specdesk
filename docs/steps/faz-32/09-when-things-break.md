# Phase 32 / 09 — When things break

**Goal:** A full disk or a lost connection leaves no half record.

**Tasks**

- Tests with real PostgreSQL: connection lost in the middle of a save, server killed during an import, an upgrade and a backup, disk full for files and for the database.
- What is wrong is said in words to the user and in the log; `health` tells it; what is found gets mended.

**Done when:** each case is a script that the nightly run repeats, and none leaves a half saved record or a file without its record.

**Out of scope:** running on several servers at once.
