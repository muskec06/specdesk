# Phase 21 / 01 — Copy a record

**Goal:** Making a record like an existing one takes one click.

**Tasks**

- "Copy" on the form and in the record menu: a new, unsaved form with the values and table rows of the record.
- Left out: record number, unique and readonly fields, the workflow state (starts at the first), attachments, dates the platform sets.
- Same through the text form, so agents and tests see what is copied; keyboard and command palette entry.

**Done when:** a purchase order with lines is copied, changed and saved in `scripts/ui-smoke.mjs`; field rules (`read`, `write`) hold for the copy.

**Out of scope:** copying child records of other objects; templates.
