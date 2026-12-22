# Phase 17 / 04c — Smaller gaps, and a rebuild

**Goal:** Gaps 4–7 and 9–13 of examples/helpdesk/README.md, then the same brief again.

**Tasks**
- Hooks: unknown keys of `ctx.records.list` and an `update` without a version say so; the
  signatures are one call away for an agent.
- List users, sample data with required readonly fields, `scaffold hook` twice, `home` page,
  objects kept out of the menu, `values` with a transition, board colors.
- Harness: data checks with update and transition; checks for what 02 missed; rebuild with a
  fresh Sonnet subagent and compare.
- Render goldens of examples/helpdesk.
- App component CSS (`component-bundle.ts`, faz-12/04) loads after the main sheet in the same
  `utilities` layer, so its `.inline-flex` beats `md:hidden`: apps with components show the phone
  menu button on desktops (found in 03).

**Done when:** the rebuild meets the brief with fewer calls; results recorded.

**Out of scope:** gap 14 (measures of a share or a duration): candidate for later.
