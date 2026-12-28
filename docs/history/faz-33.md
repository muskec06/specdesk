# faz-33: handoff notes

### faz-33/01 — done (af47f24)

- What exists: `signals` in app.yaml (`signalSchema`), spec `signals.ts` (`checkSignals` SG001–SG005, `signalTime`, `signalMisfit`), `SignalDef` in `model.app.signals` (times in ms, `read` filled in from `of`); `modelFor` leaves out those a role may not read; `specdesk schema signals`, also over MCP
- For the next step: whoever writes is asked against the whole model, as a role that only writes does not see the signal in its own; `signalMisfit(def, value)` says why a value is refused
- Run: `npx vitest run packages/spec/src/signals.test.ts`
- Decision: D-328
- Room: views text 5097 of 5195 (its query line is short now, in full in the general one), studio 96.5 of 100 KB (settings and theme are parts of their own)
- Open: no editor in the studio, as source only (planned in 33/04); `breaks` case `full` allows a refused read now, as PostgreSQL may let no new connection in

### faz-33/02 — done (1d7c902)

- What exists: core `live/signals.ts` (`createSignalHub`: `start`, `publish`, `read`, `close`), channel `specdesk_signals`; `records.readable(ctx, object, ids)`; `Db.listen(channel, on, back)` calls `back` when it listens again; server `signals.ts` (`POST` and `GET /_signals`), `DA023`; page docs/site/signals.md; `breaks` case `signals` with two servers
- For the next step: the hub has no subscribers yet; a value that is taken goes through `put` (own ones at once, those of others when they are heard), that is the place to tell streams; rights are in `mayRead` and `readable`
- Run: `npx vitest run packages/core/src/live packages/server/src/signals.test.ts`; `node scripts/breaks.mjs signals`
- Decision: D-329
- Measured (real PostgreSQL, 8 savers, 2 listeners): 8,609 saves a second without and 8,699 with 1,000 values a second; spread within 2 ms of the batch
- Open: the whole way of 1,000 values a second through the API is measured in 33/06; a server of an app with signals keeps a second connection of its pool for listening

### faz-33/03 — done (b55ab67)

- What exists: server `live.ts` (`liveRoute`, `parseWatch`, `eventWriter`), core `SignalHub.follow(ctx, watch, wake)` → `take`, `refresh`, `stop`; web `model/signals.ts` (`createSignalFeed`, `watchText`), loaded only by apps with signals
- For the next step: `useApp().signals` (unset without signals or while its part loads): `watch([{signal, key?}])` → off, `get(signal, key)` (same object until there is news; `since` by the device's clock), `all(signal)`, `on(tell)`; made for `useSyncExternalStore`
- Run: `npx vitest run packages/server/src/{live,signals}.test.ts packages/ui/src/model/signals.test.ts`
- Decision: D-330
- Measured: 20 clients that read nothing for a minute at 6,000 values a second: memory flat at 311 MB, 5 MB of 102 MB written to each, then the newest values
- Open: no app shows a value yet, so no browser script has it; it comes with 33/04

### faz-33/04a — done (8bb2b37)

- What exists: `kpi` and `chart` with `signal` (spec views.ts `SIGNAL_BLOCKS`, model block `kind: signal`); web `model/signal-values.ts` (`loadSignalBlock`, `readings`, `signalChart`, `sampleSignals`), `app/signal-block.tsx`; `source.signals(watch)`; `feed.follows(signal, key)`; `render --text --server <url>` with `SPECDESK_TOKEN`; scripts/ui-signals.mjs (nightly)
- For the next step: page editor and the editor of `signals` are 04b; the app in scripts/ui-signals.mjs is what must be possible there; `PLANNED` names 04b
- Run: `npx vitest run packages/ui/src/app/signal-block.test.tsx packages/cli/src/render-signals.test.ts`; `node scripts/ui-signals.mjs` (build:app first)
- Decision: step split into 04a and 04b; D-331
- Fixed beside it: the test "lets others work between two records" was too short for a fast machine (1200 labels now)
- Open: each number with `of` asks for its record by a request of its own, as each `kpi` over records does
