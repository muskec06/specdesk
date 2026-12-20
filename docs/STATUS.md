# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-15/04a-live-server
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-19-faz-14-faz-sonu.md](reports/2026-12-19-faz-14-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | done |
| 4 | View language (kanban, master-detail, dashboard, custom page) | done |
| 5 | Business logic (hooks, workflow, computed fields) | done |
| 6 | Agent tooling (MCP, scaffold, eval) | done |
| 7 | Low-code studio | done |
| 8 | Reports, print, files, i18n | done |
| 9 | Productization (Docker, docs, demo, packages) | done |
| 10 | Spec language v2 | done |
| 11 | Integrations | done |
| 12 | UI flexibility | done |
| 13 | Production hardening | done |
| 14 | Release 0.2 | done |
| 15 | Collaboration | active |

## Phase 15 — Collaboration

| Step | Status | Commit |
| --- | --- | --- |
| [00-agents-read-real-data](steps/faz-15/00-agents-read-real-data.md) | done | c987e19 |
| [01a-comments-api](steps/faz-15/01a-comments-api.md) | done | edf2507 |
| [01b-comments-ui](steps/faz-15/01b-comments-ui.md) | done | 7cbdc44 |
| [02a-assignments-api](steps/faz-15/02a-assignments-api.md) | done | 07974c7 |
| [02b-assignments-ui](steps/faz-15/02b-assignments-ui.md) | done | 005c459 |
| [03a-timeline-api](steps/faz-15/03a-timeline-api.md) | done | 9009a62 |
| [03b-timeline-ui](steps/faz-15/03b-timeline-ui.md) | done | 6e9cbb6 |
| [04a-live-server](steps/faz-15/04a-live-server.md) | pending | |
| [04b-live-ui](steps/faz-15/04b-live-ui.md) | pending | |
| [05-agent-proposals](steps/faz-15/05-agent-proposals.md) | pending | |
| [06-phase-15-close](steps/faz-15/06-phase-15-close.md) | pending | |

## Latest handoff notes

### faz-15/03b-timeline-ui — done (6e9cbb6)
- Has: ui model/activity.ts (activityModels, activityLines), app/activity.tsx (Activity panel with "Show older", ActivityItem), DataSource timeline/activity, FormViewModel.activity(+More, ACTIVITY_PAGE 10), spec block `activity: {object, limit}` with dashboard model/render/UI and studio palette; example page /p/activity uses it
- Next step uses: query keys ['activity', object, id, version], ['comments'…], ['assignments'…] to invalidate on live updates
- Run: `npx vitest run packages/ui/src/app/activity.test.tsx`
- Decision: D-180 (block named activity; History only as fallback; sample audit times = SAMPLE_NOW)
- Open: none

### faz-15/03a-timeline-api — done (9009a62)
- Has: core data/timeline.ts (createTimeline record/object, visibleChanges, TIMELINE_LIMIT), records.ts exports physicalOf, PL023 bad cursor; server routes `/:object/:id/_timeline`, `/:object/_timeline`; OpenAPI TimelineEvent; docs/site/timeline.md
- Next step uses: GET …/_timeline?limit&before → {data: TimelineEvent[{id, at, kind, record_id, user, transition?, changes?, body?, assignee?, due_date?}], next}
- Run: `npx vitest run packages/core/src/data/timeline.test.ts packages/server/src/timeline.test.ts`
- Decision: D-179 (SQL union, µs cursor, hidden fields as the visibility rule)
- Open: step 03 split into 03a/03b; UI, text render and page block are 03b

### faz-15/02b-assignments-ui — done (005c459)
- Has: ui app/assignments.tsx (Assignees bar under the form title, dialogs for assign/due/remove, menu with Mark done), model/views.ts (assignmentModels, todayIn, FormViewModel.assignments), filters.ts (assignedToMe, toggleAssigned), DataSource assignments/assign/updateAssignment/removeAssignment, fake assignmentStore + members option
- Next step uses: loadFormView pattern for panels; render line `assigned: Name (due D, overdue|done)` only when there are assignments
- Run: `npx vitest run packages/ui/src/app/assignments.test.tsx`
- Decision: canAssign = vm.canSave (client hint; the server decides); palette "<object> assigned to me" is the menu entry
- Open: no cross-object "my work" page (needs an API listing a user's assignments; later)

## Tried and dropped
- (none)
