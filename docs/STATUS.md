# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-15/03a-timeline-api
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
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
| [03a-timeline-api](steps/faz-15/03a-timeline-api.md) | pending | |
| [03b-timeline-ui](steps/faz-15/03b-timeline-ui.md) | pending | |
| [04-live-updates](steps/faz-15/04-live-updates.md) | pending | |
| [05-agent-proposals](steps/faz-15/05-agent-proposals.md) | pending | |
| [06-phase-15-close](steps/faz-15/06-phase-15-close.md) | pending | |

## Latest handoff notes

### faz-15/02b-assignments-ui — done (005c459)
- Has: ui app/assignments.tsx (Assignees bar under the form title, dialogs for assign/due/remove, menu with Mark done), model/views.ts (assignmentModels, todayIn, FormViewModel.assignments), filters.ts (assignedToMe, toggleAssigned), DataSource assignments/assign/updateAssignment/removeAssignment, fake assignmentStore + members option
- Next step uses: loadFormView pattern for panels; render line `assigned: Name (due D, overdue|done)` only when there are assignments
- Run: `npx vitest run packages/ui/src/app/assignments.test.tsx`
- Decision: canAssign = vm.canSave (client hint; the server decides); palette "<object> assigned to me" is the menu entry
- Open: no cross-object "my work" page (needs an API listing a user's assignments; later)

### faz-15/02a-assignments-api — done (07974c7)
- Has: core data/assignments.ts (createAssignments list/assign/update/remove, remindOverdue, assignmentReminders), data/record-access.ts (readableRecord, mayUpdate, memberWhoCanRead), sd_core.assignments (schema 9), PL019–PL022, `_assigned=me` (ListQuery.assignedToMe)
- Next step uses: routes `/:object/:id/_assignments` (GET, POST {user, due_date} 201, PATCH {due_date|done}, DELETE 204); Assignment {id, user, assigned_by, due_date, done_at, mine}
- Run: `npx vitest run packages/core/src/data/assignments.test.ts packages/server/src/assignments.test.ts`
- Decision: D-178 (permissions follow the record; daily reminder job always on in serve)
- Open: UI (form panel, "My assignments" list filter) is 02b

### faz-15/01b-comments-ui — done (7cbdc44)
- Has: ui app/comments.tsx (Comments panel, CommentBox with @ completion, mentionAt, suggest); model/source.ts CommentItem + optional DataSource comments/addComment/editComment/deleteComment; views.ts commentModels, FormViewModel.comments; text/render.ts `comments (N):` / `comments: none`; node record-source and fake-source (commentStore)
- Next step uses: FormViewModel/renderForm pattern for assignees; fake-source writes log; i18n `comments.*`
- Run: npx vitest run packages/ui/src/app/comments.test.tsx
- Decision: @ completion lists all members; the server refuses those who cannot read the record (PL017)
- Open: ui-visual/smoke only in the nightly run

## Tried and dropped
- (none)
