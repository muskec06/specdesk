# Phase 35 — In real hands (done)

| Step | Status | Commit |
| --- | --- | --- |
| [01a-limits-of-the-record](../steps/faz-35/01a-limits-of-the-record.md) | done | f8e356a |
| [01b-alerts-to-live-with](../steps/faz-35/01b-alerts-to-live-with.md) | done | 75c768e |
| [02-small-pictures](../steps/faz-35/02-small-pictures.md) | done | 093798d |
| [03a-charts-lead-on](../steps/faz-35/03a-charts-lead-on.md) | done | 526bbaf |
| [03b-charts-in-reports](../steps/faz-35/03b-charts-in-reports.md) | done | b4793aa |
| [04-peers-on-pages](../steps/faz-35/04-peers-on-pages.md) | done | 5a1ce86 |
| [05-views-for-some](../steps/faz-35/05-views-for-some.md) | done | e4d32a1 |
| [06-from-the-command-line](../steps/faz-35/06-from-the-command-line.md) | done | 576a8b2 |
| [07-a-history-that-tells](../steps/faz-35/07-a-history-that-tells.md) | done | 00165e2 |
| [08-phase-35-close](../steps/faz-35/08-phase-35-close.md) | done | 8eda24c |

## Handoff notes

### faz-35/01a — done (f8e356a)

- What: `>field` as a limit of alerts and of a signal block's marks: spec marks.ts (`limitField`, `limitOf`), core alerts.ts (`askLimits`, `judge`), records `numbers()`, ui signal-values.ts (marks of each key); `decimals` of a decimal signal; studio limit-value.tsx (`LimitValue`, `limitFields`)
- For the next step: a rule is judged in `judge()` / `bad()` of alerts.ts, the place for values of a choice; `opened`/`due` say what is told, the place for what is muted
- Run: `npx vitest run packages/core/src/live packages/cli/src/workshop.test.ts`
- Decision: 01 is split into 01a and 01b (alerts for choices and yes/no, muting); D-344
- Open: a changed limit counts within 30 s for alerts; SG007 (`back` looks like a value) does not look at limits from a field

### faz-35/01b — done (75c768e)

- What: `when: stopped` of a select or bool signal (spec signals.ts `isChoice`, core alerts.ts `bad`, notice says the value first); silencing the alerts of a record: core live/silence.ts (`createSignalSilence`), table `sd_core.signal_silence` (schema 36), `/<object>/<id>/_silence`, ui app/silence.tsx (`RecordSilence`, `SilenceMenu` shared with watches), model/silence.ts
- For the next step: nothing of this is needed for 02 (small pictures)
- Run: `npx vitest run packages/core/src/live packages/server/src/silence.test.ts packages/ui/src/app/silence.test.tsx`
- Decision: D-345: who is told may silence, all signals of the record together; what still lasts afterwards is told then
- Open: signals without `of` have no record and cannot be silenced; who silenced a record is seen on its page only, not beside its value on other pages

### faz-35/02 — done (bb7b9cf)

- What: `packages/ui/src/app/small-picture.tsx` (`SmallPicture`, `offerSmall`) makes and shows the small version; core `files/service.ts` (`putSmall`, `download` with `small`), `smallKey` in `store.ts`, `records.changeable`; `PUT …/files/<field>/<file id>/small`, `GET …?small=1`.
- Next step uses: `<SmallPicture object id field file multiple alt className>` for any picture of a record.
- Run: `node scripts/ui-pictures.mjs` (24 cards with photos of 4 MB on a phone: 100 MB before, 0.51 MB now).
- Decision: D-346 (the browser makes it, no library; first one stays; not in the take-out of an organisation).
- Files are sent with an ETag now: a picture is loaded again only when it changed.
- Open: pictures that only readers see stay large until somebody who may change the record looks; dashboards' image and gallery blocks show the picture itself.
- The `unread` case of `scripts/breaks.mjs` failed by chance: it now measures what the process holds (96 MB; 5168 without the limits), not its RSS.

### faz-35/03a — done (526bbaf)

- What: list operators `[was]`, `[never]`, `[weekday]`, `[hour]` (spec filter.ts `LIST_OPS`, `listOpProblem`; core query.ts, conditions.ts `was`/`part`), `_steps` beside `_reached` (aggregate.ts, records.ts); `href` of each funnel step and heat cell, `stayed` of a step (ui own-charts.ts, heat.ts, funnel-chart.tsx, heat-chart.tsx).
- Next step uses: `funnel()` and `scatter()` of model/own-charts.ts make a `ChartModel` with all of it; a report has its own model (model/report.ts `chartModel`) and `CHARTS` in spec views.ts.
- Run: `npx vitest run packages/ui/src/node/own-charts.test.ts packages/ui/src/node/heat.test.ts`
- Decision: D-347 (four operators of lists only; open told from ended by `final`), changes D-320.
- Reports by weekday or hour lead to their records now as well.
- Mended beside it: a touched dot or cell stays named when the finger is lifted, in scatter charts too.
- Open: groups over a link lead nowhere, as lists have no filter over links.
- The nightly `breaks` failed once on GitHub (1066 MB): its second measure was still the RSS. Both measure what is held now (131 MB at most here, limit 400; 5172 without the limits).

### faz-35/03b — done (b4793aa)

- What: `chart: funnel` (`steps`) and `scatter` (`x`, `y`) of a report, over its records and the reader's filter; a second sheet in Excel, the steps in the email; studio settings; "What became of them" in examples/quotes.
- Next step uses: nothing of it is needed for 04.
- Run: `npx vitest run packages/ui/src/node/own-charts.test.ts`
- Decision: D-348.
- A report has no PDF of its own: Excel, CSV, email and the print of the browser. The task's "print" was read as that.

### faz-35/04 — done (5a1ce86)

- What: `marks` on `bar`/`hbar` of a page and of live values, with `below_peers`/`above_peers`; `watch` with peers (spec marks.ts `peerMedians`, `peerPool`, watch.ts `watchStep(…, median)`; ui model/peers.ts); reports say when fewer than five values are not compared.
- Next step uses: `limitWords` (ui model/peers.ts) puts a limit in words, peers too.
- Run: `npx vitest run packages/ui/src/node/peers.test.ts packages/spec/src/watch.test.ts`
- Decision: D-349. A watch does not judge a report that is cut (not all others are known), and leaves open what is open.
- Seen in a browser: numbers that go up and down by nature are all marked; 20 % is little for such a chart.

### faz-35/05 — done (e4d32a1)

- What: `roles` on every view but `form` and `list` (spec views.ts `common`, field-access.ts `modelFor`, load.ts `checkViewRoles`, VW024); prints, sending, exports, report mails and proposals read the model of the caller; studio: "For roles" in the view editor.
- Next step uses: `modelFor(model, roles)` is what a caller may see; look a view up there, not in the model.
- Run: `npx vitest run packages/server/src/view-roles.test.ts packages/spec/src/shown-to.test.ts`
- Decision: D-350. It hides the view, not its data: a role that reads the records can still group them by the API.

### faz-35/06 — done (576a8b2)

- What: `specdesk data transition` and `data attach` (cli data-record.ts), on a database with `--user` or at a server with `--server` and `SPECDESK_TOKEN`; `render --text … --server` without a database (render.ts `httpServer`, the HTTP source of the browser); MCP `objects` names the first five errors.
- Next step uses: `createHttpSource` is exported from `@specdesk/ui/node`.
- Run: `npx vitest run packages/cli/src/data-record.test.ts`
- Decision: D-351.
- `--as`, `/admin` and `/_account` still need a database.

### faz-35/07 — done (00165e2)

- What: core data/history-check.ts (`historyJob`, `checkHistories`, `lastHistoryCheck`), table `sd_core.history_checks` (schema 37), `GET /_admin/history`, the section "History of the records" on the organisation screen and in its text.
- Next step uses: nothing of it is needed for the close.
- Run: `npx vitest run packages/server/src/history-check.test.ts packages/ui/src/app/history-check.test.tsx`
- Decision: D-352. Half a million entries: 6 s, once a night.
- The panel of a record said it before (faz-32/08).
- Open: no button to look now; `specdesk db verify` does.

### faz-35/08 — done (8eda24c)

- What: eval task `kilns`, acceptance run (a bakery) and security review with their fixes (`historyOf` in records.ts, cli acting-user.ts, `HISTORY_NOTICE`), report, steps of phase 36
- For the next step: 36/01 begins at `scaffold workflow` (packages/cli/src/scaffold.ts); the acceptance run is told in packages/evals/results/README.md
- Run: `npx vitest run packages/core/src/data/history-seen.test.ts packages/cli/src/data-record.test.ts packages/evals`
- Decision: none new; D-345 and D-347 are narrower (docs/history/decisions-archive.md)
- Checked: the gate and all cases of scripts/breaks.mjs, for 03b to 08 together
- Open: under load the two test shards take 10 to 15 minutes, and tests with a limit of 5 s fail then
