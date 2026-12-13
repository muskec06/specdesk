# Phase 7 / 06 — Roles, permissions and workflow editor

**Goal:** Edit who may do what and an object's status workflow in the browser.

**Tasks**
- Permission matrix: roles × operations per object (read, create, update, delete, all), plus row rules as text with inline check.
- Workflow editor: states, transitions (from, to, roles, notify), final states; a simple state diagram rendered from the spec (no free drawing).
- Writes go through the studio API as patches.

**Done when:** Tests on the written YAML and the text dump; push.

**Out of scope:** Hook code editing (hooks stay TypeScript files).
