# Phase 17 — history

## Steps

| Step | Status | Commit |
| --- | --- | --- |
| [01-proposal-checks](../steps/faz-17/01-proposal-checks.md) | done | 1051978 |
| [02-helpdesk-build](../steps/faz-17/02-helpdesk-build.md) | done | 0e01a80 |
| [03-my-work](../steps/faz-17/03-my-work.md) | done | 6c1b945 |
| [04a-dynamic-filters](../steps/faz-17/04a-dynamic-filters.md) | done | 0736351 |
| [04b1-row-rules](../steps/faz-17/04b1-row-rules.md) | done | 5bd8ca8 |
| [04b2-field-rules](../steps/faz-17/04b2-field-rules.md) | done | e5deab2 |
| [04c1-authoring-gaps](../steps/faz-17/04c1-authoring-gaps.md) | done | 48c1604 |
| [04c2-rebuild](../steps/faz-17/04c2-rebuild.md) | done | 73268e5 |
| [05-small-models](../steps/faz-17/05-small-models.md) | done | ba7769e |
| [06-phase-17-close](../steps/faz-17/06-phase-17-close.md) | done | ba15dd7 |

## Handoff notes

Older handoff notes of Phase 17 (moved from STATUS.md).

### faz-17/01-proposal-checks — done (1051978)
- Has: core validate.ts `checkInput(def, values, mode)` (DA002 with a guess and the field names, then DVxxx), called by `propose`; spec `LIST_PARAMS` → SD032 on object fields; MCP `data` proposals now notify deciders (they did not before)
- Next step uses: packages/evals/builds/inventory.yaml as the brief format, packages/evals/results/README.md; Sonnet subagent through the MCP tools only
- Run: `npx vitest run packages/core/src/data/proposals.test.ts`
- Decision: D-193 (spec checks at propose time; q/sort/limit/offset are not field names)

### faz-17/02-helpdesk-build — done (0e01a80)
- Has: examples/helpdesk (7 objects, built by a Sonnet subagent, hooks corrected by hand), packages/cli/src/helpdesk.test.ts (hooks and job on PGlite), evals builds/helpdesk.yaml, results 2026-12-22-helpdesk-build.jsonl (10/10 checks, 109 calls, 24 errors, 98.9k tokens)
- Gaps by cost (all 14 in examples/helpdesk/README.md): link filter `{field}` silently skipped; no `$user`/now in filters, `check` accepts them; no row-value or field permissions; `ctx.records` undocumented and quiet about mistakes; no user list in `data`; render crash on required readonly sample fields
- Next step uses: core data/assignments (15/02a), proposals.ts `mayDecide`/list, ui proposals.tsx page as the model for `/_work`
- Run: `npx vitest run packages/cli/src/helpdesk.test.ts`
- Decision: step 04 split by gap into 04a (dynamic filters), 04b (access rules), 04c (authoring gaps, rebuild)
- Open: the acceptance checks were too weak (two broken hooks passed); 04c adds checks

### faz-17/03-my-work — done (6c1b945)
- Has: core data/work.ts `myWork` (assignments.ts `mine`, proposals.ts `list({decidable})`), `GET /api/v1/_work`; ui model/work.ts `loadWork`, app/work.tsx (`/_work`, count in the menu), `renderWork`, `render --text /_work`; live key `['work']`
- Next step uses: core query.ts `parseQuery` (both callers: records.ts `checkLinks`, link-picker.tsx `pickQuery`), spec load.ts SD044, ui fake-source.ts filters
- Run: `npx vitest run packages/core/src/data/work.test.ts packages/ui/src/app/work.test.tsx`
- Decision: at most 200 of each kind, `more` when there are others; every role sees My work, even one that reads nothing
- Open: apps with custom components show the phone menu button on desktops (CSS order, older bug → 04c)

### faz-17/04a-dynamic-filters — done (0736351)
- Has: spec filter.ts (`resolveValue`, `filterProblem`, `fillFilter`, `filterRefs`, `resolveFilter`), used by check (VW004, SD044), core `parseQuery(def, params, {userId, now})`, `checkLinks`/`dependentLinks` in records.ts, the form (`clearedLinks`, `Widget valueOf`) and the fake source; form `related` takes `match`
- Next step uses: `parseQuery` with a context for a permission's row filter (`$user` works there), records.ts `rowScope`, core permissions.ts `Access`
- Run: `npx vitest run packages/spec/src/filter.test.ts packages/ui/src/app/link-filter.test.tsx packages/cli/src/helpdesk.test.ts`
- Decision: D-194 (`h|d|w` offsets in UTC, empty `{field}` drops its term, no computed or fetched fields); schema text budgets raised by 90 and 70 bytes
- Open: `render` on helpdesk's sample data still crashes (gap 6 → 04c); values a before_save hook writes are not checked against link filters

### faz-17/04b1-row-rules — done (5bd8ca8)
- Has: spec permissions.ts (`access` → none | all | RowRule[], `allows(def, access, doc, ctx)`, `readRuleFields`), core conditions.ts (`condition`, `rowCondition`), permissions.ts (`seesHistory`, `historyAccess`), records.ts `checkRowRule` (PE004), live.ts `rowOf`; SD047 in load.ts; studio field "Rows where"
- Next step uses: the same entry points for field rules: `read`/`visible` in records.ts, `parseQuery` and `queryableFields` (filter, sort, group, search on a hidden field), timeline.ts `visibleChanges`, proposals `values`, links `lookup`, webhooks stay whole
- Run: `npx vitest run packages/core/src/data/row-rules.test.ts` (a test per read path; SQL and memory agree)
- Decision: D-195; one rule per role (no list of rules); users link only records they may read (breaking)
- Open: notifications of a workflow go to the named roles whatever rows they read; a transition that takes the record out of the rows leaves the form on "not found"

### faz-17/04b2-field-rules — done (e5deab2)
- Has: spec field-access.ts (`mayReadField`, `mayWriteField`, `hiddenFields`, `modelFor(model, roles)`), field-rules.ts (SD048 checks), core records.ts (`seenBy`, `shownTo`, `fieldIssues`), `/_spec` per caller, studio settings read/write
- Next step uses: `modelFor` for hiding objects from the menu; helpdesk now has 5 objects (`ticket.internal_notes` instead of `ticket_note`)
- Run: `npx vitest run field-rules`; `pnpm specdesk render --text examples/helpdesk /ticket/new --as requester`
- Decision: D-196; child fields take the rule of their table field; hooks and webhooks see every field
- Open: the studio uses the app model of the signed-in user, so someone who edits the spec without a field's read role does not see that field in the view editor's choices (the YAML shows it)

### faz-17/04c1-authoring-gaps — done (48c1604)
- Has: core hooks/records.ts (`hookRecords`: refuses unknown list keys and updates without a version), records.ts `transition(..., { values })`, spec `hooksSummary` (`schema hooks`), views `color_by` on kanban and `hidden` in _app.yaml, `seriesColor` in charts.tsx, component CSS with the UI's classes, helpdesk render goldens (packages/cli/fixtures/render/helpdesk)
- Next step uses: MCP `data`: `transition` with `values`, `list` of object `user`; examples/helpdesk/README.md gap list (13 and 14 left); packages/evals/builds/helpdesk.yaml
- Run: `npx vitest run packages/cli/src/render.test.ts packages/core/src/hooks`
- Decision: D-197; 04c was split into 04c1 (platform) and 04c2 (checks and rebuild)
- Open: board colors follow the option order, not severity; the studio edits neither `color_by` nor `hidden` with buttons (YAML tab only)

### faz-17/04c2-rebuild — done (73268e5)
- Has: evals harness `runChecks` (data checks with `as`, `save`/`$name`, `get`, `update`, `transition` by from/to, `absent`), builds/helpdesk.yaml with 27 checks, round 2 in results; records.ts validates what before_save and transition hooks write, awaits `ctx.notify`, takes emails for user links
- Next step uses: `node packages/evals/dist/agent-cli.js prepare|brief|tools|call|score`, do not rebuild dist while an agent runs; packages/evals/results/README.md has the earlier Haiku runs
- Run: `npx vitest run packages/evals packages/core/src/hooks`
- Decision: D-198
- Open: un-awaited `ctx.records` calls run outside the write; child rows a hook changes are not validated; gap 14 (share, duration); DV013 names the contact by id

### faz-17/05-small-models — done (ba7769e)
- Has: clearer answers for agents: spec load.ts (view file without `views`, `object` beside `extend`), issues.ts `SHAPE_HINTS`, mcp-write.ts `unusable` note, scaffold.ts lenient compact fields; llms.txt shows view and menu files (4078 of 4096 bytes)
- Results: Haiku subagent, six tasks: 53 calls and 6/6 before, 42 and 6/6 after (5/6 in between), one run per cell; packages/evals/results/README.md
- Next step uses: results README and docs/reports/2026-12-22-faz-17-ara-2.md for the phase report
- Run: `npx vitest run packages/spec packages/cli/src/mcp-write.test.ts`
- Open: hook-rule and studio-extend did not get cheaper; the sample `note` still costs one call and one SD036; the last compact-field fix is not measured

### faz-17/06-phase-17-close — done (ba15dd7)
- Has: report docs/reports/2026-12-22-faz-17-faz-sonu.md; steps docs/steps/faz-18/01–06; Phase 17 table in docs/history/faz-17.md; nightly green on 8a6619a
- Next step uses: spec measure.ts `parseMeasure`, expr.ts, the core aggregate, examples/helpdesk (`resolved_in_time`, `resolve_hours`)
- Run: `npx vitest run packages/cli/src/helpdesk.test.ts`
- Decision: D-199 (Phase 18 = mobile; offline reading is opt-in per app)
- Open: release decisions (docs/RELEASE.md) still with the user; search p95 rose in the nightly
