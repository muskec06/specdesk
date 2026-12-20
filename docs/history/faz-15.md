# Phase 15 — history

Older handoff notes of Phase 15 (moved from STATUS.md).

### faz-15/00-agents-read-real-data — done (c987e19)
- Has: cli mcp-data.ts dataCall refuses non-read ops without --pglite (message "data <op> is off on a real database"); test in mcp-data.test.ts; reference-mcp header; 15/05 rewritten as agent proposals
- Next step uses: core platform/schema.ts (PLATFORM_SCHEMA_VERSION 7 → 8), data/audit.ts, notify (inbox, outbox), server routes, ui record form
- Run: npx vitest run packages/cli/src/mcp-data.test.ts
- Decision: D-176 (user: agents never change real data unapproved; proposals in 15/05)
- Open: agents using API keys over HTTP can still write until 15/05 adds agent keys

### faz-15/01a-comments-api — done (edf2507)
- Has: core data/comments.ts (createComments: list/add/edit/remove, mentionsIn), sd_core.comments (schema 8), PL015–PL018; spec object `comments: false`; server routes /:object/:id/_comments (+ OpenAPI Comment); docs/site/comments.md; CHANGELOG Unreleased
- Next step uses: GET/POST/PATCH/DELETE /api/v1/<object>/<id>/_comments → { data: Comment } (author, body, mentions emails, mine, edited_at)
- Run: npx vitest run packages/core/src/data/comments.test.ts packages/server/src/comments.test.ts
- Decision: D-177
- Open: no members lookup for @ completion yet (01b); deleted comments stay in the table

### faz-15/01b-comments-ui — done (7cbdc44)
- Has: ui app/comments.tsx (Comments panel, CommentBox with @ completion, mentionAt, suggest); model/source.ts CommentItem + optional DataSource comments/addComment/editComment/deleteComment; views.ts commentModels, FormViewModel.comments; text/render.ts `comments (N):` / `comments: none`; node record-source and fake-source (commentStore)
- Next step uses: FormViewModel/renderForm pattern for assignees; fake-source writes log; i18n `comments.*`
- Run: npx vitest run packages/ui/src/app/comments.test.tsx
- Decision: @ completion lists all members; the server refuses those who cannot read the record (PL017)
- Open: ui-visual/smoke only in the nightly run

### faz-15/02a-assignments-api — done (07974c7)
- Has: core data/assignments.ts (createAssignments list/assign/update/remove, remindOverdue, assignmentReminders), data/record-access.ts (readableRecord, mayUpdate, memberWhoCanRead), sd_core.assignments (schema 9), PL019–PL022, `_assigned=me` (ListQuery.assignedToMe)
- Next step uses: routes `/:object/:id/_assignments` (GET, POST {user, due_date} 201, PATCH {due_date|done}, DELETE 204); Assignment {id, user, assigned_by, due_date, done_at, mine}
- Run: `npx vitest run packages/core/src/data/assignments.test.ts packages/server/src/assignments.test.ts`
- Decision: D-178 (permissions follow the record; daily reminder job always on in serve)
- Open: UI (form panel, "My assignments" list filter) is 02b

### faz-15/02b-assignments-ui — done (005c459)
- Has: ui app/assignments.tsx (Assignees bar under the form title, dialogs for assign/due/remove, menu with Mark done), model/views.ts (assignmentModels, todayIn, FormViewModel.assignments), filters.ts (assignedToMe, toggleAssigned), DataSource assignments/assign/updateAssignment/removeAssignment, fake assignmentStore + members option
- Next step uses: loadFormView pattern for panels; render line `assigned: Name (due D, overdue|done)` only when there are assignments
- Run: `npx vitest run packages/ui/src/app/assignments.test.tsx`
- Decision: canAssign = vm.canSave (client hint; the server decides); palette "<object> assigned to me" is the menu entry
- Open: no cross-object "my work" page (needs an API listing a user's assignments; later)

### faz-15/03a-timeline-api — done (9009a62)
- Has: core data/timeline.ts (createTimeline record/object, visibleChanges, TIMELINE_LIMIT), records.ts exports physicalOf, PL023 bad cursor; server routes `/:object/:id/_timeline`, `/:object/_timeline`; OpenAPI TimelineEvent; docs/site/timeline.md
- Next step uses: GET …/_timeline?limit&before → {data: TimelineEvent[{id, at, kind, record_id, user, transition?, changes?, body?, assignee?, due_date?}], next}
- Run: `npx vitest run packages/core/src/data/timeline.test.ts packages/server/src/timeline.test.ts`
- Decision: D-179 (SQL union, µs cursor, hidden fields as the visibility rule)
- Open: step 03 split into 03a/03b; UI, text render and page block are 03b

### faz-15/03b-timeline-ui — done (6e9cbb6)
- Has: ui model/activity.ts (activityModels, activityLines), app/activity.tsx (Activity panel with "Show older", ActivityItem), DataSource timeline/activity, FormViewModel.activity(+More, ACTIVITY_PAGE 10), spec block `activity: {object, limit}` with dashboard model/render/UI and studio palette; example page /p/activity uses it
- Next step uses: query keys ['activity', object, id, version], ['comments'…], ['assignments'…] to invalidate on live updates
- Run: `npx vitest run packages/ui/src/app/activity.test.tsx`
- Decision: D-180 (block named activity; History only as fallback; sample audit times = SAMPLE_NOW)
- Open: none

### faz-15/04a-live-server — done (1c01a1b)
- Has: core db Db.listen (pglite native; pg listenOn with reconnect), live/live.ts (publishLive, createLiveHub, maySee, LIVE_CHANNEL); announcements in records audit, comments, assignments (record-access announce); server GET /api/v1/_live (SSE, keep-alive, ServerOptions live/liveHeartbeat); docs/site/live.md
- Next step uses: SSE `event: change` data {object, id, kind: record|comment|assignment, action, by}; `retry: 3000`; reconnect = refetch all
- Run: `npx vitest run packages/core/src/live packages/server/src/live.test.ts` (PostgreSQL part: SPECDESK_TEST_DATABASE_URL, nightly)
- Decision: D-181 (transactional NOTIFY, one LISTEN per process, ids only, no replay)
- Open: step 04 split into 04a/04b; streams stay open after sign-out until the tab closes (04b can close on 401 of refetches)
