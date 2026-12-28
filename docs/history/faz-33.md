# faz-33: handoff notes

### faz-33/01 — done (af47f24)

- What exists: `signals` in app.yaml (`signalSchema`), spec `signals.ts` (`checkSignals` SG001–SG005, `signalTime`, `signalMisfit`), `SignalDef` in `model.app.signals` (times in ms, `read` filled in from `of`); `modelFor` leaves out those a role may not read; `specdesk schema signals`, also over MCP
- For the next step: whoever writes is asked against the whole model, as a role that only writes does not see the signal in its own; `signalMisfit(def, value)` says why a value is refused
- Run: `npx vitest run packages/spec/src/signals.test.ts`
- Decision: D-328
- Room: views text 5097 of 5195 (its query line is short now, in full in the general one), studio 96.5 of 100 KB (settings and theme are parts of their own)
- Open: no editor in the studio, as source only (planned in 33/04); `breaks` case `full` allows a refused read now, as PostgreSQL may let no new connection in
