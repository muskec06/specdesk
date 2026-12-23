# Phase 18 — history

## Steps

| Step | Status | Commit |
| --- | --- | --- |
| [01-report-measures](../steps/faz-18/01-report-measures.md) | done | 30e41f7 |
| [02a-leftovers](../steps/faz-18/02a-leftovers.md) | done | 98eba34 |
| [02b-search-speed](../steps/faz-18/02b-search-speed.md) | done | adf344f |
| [02c-visual-polish](../steps/faz-18/02c-visual-polish.md) | done | 770132f |
| [03-phone-layout](../steps/faz-18/03-phone-layout.md) | done | 03e29d0 |
| [04-installable](../steps/faz-18/04-installable.md) | done | 1bd442b |
| [05-offline-reading](../steps/faz-18/05-offline-reading.md) | done | a9cd871 |
| [06-phase-18-close](../steps/faz-18/06-phase-18-close.md) | done | 0e25afa |

## Handoff notes

Older handoff notes of Phase 18 (moved from STATUS.md).

### faz-18/01-report-measures — done (30e41f7)
- Has: spec measure.ts `share where <f>[ of <f>]` (MeasureParts `of`), expr.ts `hours_between(a, b)`; core aggregate.ts/report.ts/records.ts share in SQL; ui model/report.ts `SHARE_FIELD`, format.ts `percentText`, view-editor.tsx edits measures with conditions as text; helpdesk `in_time`, `resolve_hours` computed, hook `measure_resolution` gone
- Next step uses: core records.ts `beforeSave`/`checkLinks` (DV013), hooks/records.ts `hookRecords`, cli mcp-write.ts `dropObjectRefs`, scripts/bench.mjs
- Run: `npx vitest run packages/spec/src/measure.test.ts packages/core/src/data/report.test.ts packages/ui/src/app/report.test.tsx`
- Decision: D-200; `schema views` budget +40 bytes
- Open: search p95 rose because of slower runners, not code (A/B on one machine: equal), but the nightly bench failed once at 201 ms → 18/02

### faz-18/02a-leftovers — done (98eba34)
- Has: core hooks/calls.ts `createHookCalls` (call, run, close), used by data/records.ts `runHooks` and jobs/runner.ts; records.ts `hookRows`, `mismatches` (DV013 in words); ui model/views.ts leaves out transitions of other roles; cli mcp-write.ts `sampleFor`
- Next step uses: core data/query.ts and conditions.ts (`search` condition), schema/physical.ts indexes, migrate/, scripts/bench.mjs
- Run: `npx vitest run packages/core/src/hooks packages/core/src/jobs packages/cli/src/mcp-write.test.ts`
- Decision: D-201; step 02 split: search speed is 02b
- Open: rows a hook left alone are not validated again (on purpose); the API still lists transitions of other roles with their blockers

### faz-18/02b-search-speed — done (adf344f)
- Has: core migrate/search-index.ts (`planSearchIndexes`, `createSearchIndexes`, `dropSearchIndexes`, `searchIndexText`), called by `applyMigration` when it gets the model; `createPgliteDb(dir, { pg_trgm })` for tests; `db plan`, `db apply` and `serve --migrate` name the indexes
- Nightly bench p95: common word 21 ms, one record 8, across the app 27, every record 85 (before, slow runner: 148, 201, 189, 155)
- Next step uses: nothing from here; phone layout starts in packages/ui/src/app (shell, list, form)
- Run: `npx vitest run packages/core/src/migrate/search-index.test.ts`
- Decision: D-202
- Open: one or two letters and searches matching nearly everything still read the table; auth.test.ts no longer fails at the turn of a minute

### faz-18/02c-visual-polish — done (770132f)
- Has: spec icons.ts (`ICON_NAMES`), tone.ts (`optionTones`), keys `icon`, `tone`, `sample`, `logo_dark`; ui components/icon.tsx, logo.tsx, app/lazy-page.tsx (studio, proposals, integrations), model/views.ts `currentHref`, workflow.ts `tonesOf`, charts.tsx `partColors`; core sample.ts `history`, `userOf`
- Next step uses: app/form.tsx (side column under `@4xl`, header buttons), table-editor.tsx (scrolls sideways on a phone), list.tsx, shell.tsx header and demo banner
- Run: `node scripts/ui-visual.mjs` (after build and build:app), `npx vitest run packages/spec/src/tone.test.ts packages/ui/src`
- Decision: D-203; a wrong key inside a map form is now named (issues.ts `invalid_union`); `schema` budget 2900
- Open: the compare block says "sum Total" without a label; long item names are still cut in child tables at 1280 px; the studio has no picker for `icon` and `tone`

### faz-18/03-phone-layout — done (03e29d0)
- Has: ui `app/phone.ts` (`usePhone`), `app/record-cards.tsx` (`RecordCards`), CSS variant `touch:` and `.sd-tap` in tokens.css; drawer as a dialog with the account actions; form action bar; board Move menu; calendar day list; `scripts/ui-phone.mjs` in the nightly (86 screens, 0 problems; 82 of 82 failed before)
- Next step uses: `viewport-fit=cover` and safe-area insets are in place for the installed app; bars at the bottom are `z-20`
- Run: `node scripts/ui-phone.mjs` (after build and build:app), `npx vitest run packages/ui/src/app/phone.test.tsx`
- Decision: D-204 (phone layout is derived, no spec keys; 44 px on phones and touch screens)
- Open: reports still scroll sideways in their box; long bar charts show only the highest value; the studio is not laid out for a phone; checked in Chromium's phone emulation, not on a real iPhone

### faz-18/04-installable — done (1bd442b)
- Has: server `pwa.ts` (`buildShell`: page head, manifest, worker, letter icon; `WORKER` text), ui `app/updates.ts` (`startWorker`, `useUpdateReady`, `reloadToUpdate`), `app/offline.tsx` (`OfflinePage`), `theme.icon`, `scripts/ui-offline.mjs` in the nightly
- Next step uses: `SourceError.unreachable` (status 0, 502-504) and the `offline` status in app.tsx `Root` are where kept records would open the app; the worker never touches `/api/`; kept sets are named `sd-shell-<version>`
- Run: `node scripts/ui-offline.mjs` (after build and build:app), `npx vitest run packages/ui/src/app/updates.test.tsx packages/server/src/app.test.ts`
- Decision: D-205 (files from one kept set of one version; the user's reload switches; API never kept)
- Open: the examples have no `theme.icon`, so on an iPhone they get no icon; tested in Chromium only

### faz-18/05-offline-reading — done (a9cd871)
- Has: ui `model/keeping.ts` (`keepingSource` around the HTTP source, `readOnlyModel`), `model/keep-store.ts` (IndexedDB and memory), `OfflineBanner`/`useOffline` in `app/offline.tsx`; spec `offline: true | {days}` → `app.offline.days`; docs/site/offline.md; the helpdesk example uses it
- Next step uses: phase close: report, Phase 19 plan; nightly runs ui-phone and ui-offline for the first time
- Run: `node scripts/ui-offline.mjs` (after build and build:app), `npx vitest run packages/ui/src/model/keeping.test.ts packages/ui/src/app/offline.test.tsx`
- Decision: D-206 (opt-in, one owner, read rights only while offline, not encrypted and documented)
- Open: a request that hangs on a very weak network waits for the browser's own timeout before the kept answer shows; files and pictures are not kept; a part never opened shows a plain error; no studio field for `offline`; offline writes undecided

### faz-18/06-phase-18-close — done (0e25afa)
- Has: docs/reports/2026-12-22-faz-18-faz-sonu.md, docs/steps/faz-19/01–06, roadmap in PROJECT.md; nightly 51168754712 on 25057a9 green, 5 of 5 jobs
- Next step uses: the list in docs/steps/faz-19/01-leftovers.md; `model/keeping.ts` (`read`) for the weak network, `theme.icon` for the PNG icons
- Run: `node scripts/ui-phone.mjs`, `node scripts/ui-offline.mjs` (after build and build:app)
- Decision: D-207 (Phase 19 is the studio; offline writes stay out)
- Open: nobody tried a real phone yet; the release answers in docs/RELEASE.md are the user's
