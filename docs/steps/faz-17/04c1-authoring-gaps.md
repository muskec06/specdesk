# Phase 17 / 04c1 — Smaller gaps

**Goal:** Gaps 4–7 and 9–12 of examples/helpdesk/README.md closed in the platform.

**Tasks**
- Hooks: unknown keys of `ctx.records.list` and an `update` without a version say so; the
  signatures are one call away for an agent (`schema hooks`).
- List users, sample data with required readonly fields, `scaffold hook` twice, `home` page,
  objects kept out of the menu, `values` with a transition, board colors.
- Render goldens of examples/helpdesk.
- App component CSS loads after the main sheet, so its `.inline-flex` beat `md:hidden`: apps with
  components showed the phone menu button on desktops (found in 03).

**Done when:** each gap has a test and is marked in the README.

**Out of scope:** harness and rebuild (04c2).
