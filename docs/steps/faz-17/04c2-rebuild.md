# Phase 17 / 04c2 — Checks that see broken results, and a rebuild

**Goal:** Know whether 04a–04c1 helped: the same brief, a fresh agent, stronger checks.

**Tasks**
- Harness: data checks with update and transition (record of an earlier step), as another role;
  checks for what 02 missed: editing a published article, the contact filter, what a requester
  sees and may set, overdue without a job.
- Build examples/helpdesk's brief again with a fresh Sonnet subagent into a scratch folder and
  compare calls, errors, tokens and gaps with the build log in examples/helpdesk/README.md.
- Fix small problems the rebuild shows; list larger ones.
- Values a before_save hook writes are not checked against link filters: check or document.
- The sample `note` object (gap 13): see whether the guide's new wording is enough.

**Done when:** the rebuild meets the brief with fewer calls; results recorded.

**Out of scope:** gap 14 (measures of a share or a duration): candidate for later.
