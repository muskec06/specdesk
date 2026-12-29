# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 03a-charts-lead-on
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-29-faz-34-faz-sonu.md](reports/2026-12-29-faz-34-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34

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
| 15 | Collaboration | done |
| 16 | Search and views | done |
| 17 | Third reference app | done |
| 18 | Mobile | done |
| 19 | Studio | done |
| 20 | People and daily use | done |
| 21 | Everyday records | done |
| 22 | Time and structure | done |
| 23 | Money and routine | done |
| 24 | Deadlines and approvals | done |
| 25 | Moving in | done |
| 26 | Safe and private | done |
| 27 | Ready for 0.3 | done |
| 28 | Fewer hooks | done |
| 29 | Values that stay right | done |
| 30 | Living dashboards | done |
| 31 | From what is there | done |
| 32 | At a glance | done |
| 33 | Live values | done |
| 34 | Rounded off | done |
| 35 | In real hands | active |

## Phase 35 — In real hands

| Step | Status | Commit |
| --- | --- | --- |
| [01a-limits-of-the-record](steps/faz-35/01a-limits-of-the-record.md) | done | f8e356a |
| [01b-alerts-to-live-with](steps/faz-35/01b-alerts-to-live-with.md) | done | 75c768e |
| [02-small-pictures](steps/faz-35/02-small-pictures.md) | done | 093798d |
| [03a-charts-lead-on](steps/faz-35/03a-charts-lead-on.md) | pending | |
| [03b-charts-in-reports](steps/faz-35/03b-charts-in-reports.md) | pending | |
| [04-peers-on-pages](steps/faz-35/04-peers-on-pages.md) | pending | |
| [05-views-for-some](steps/faz-35/05-views-for-some.md) | pending | |
| [06-from-the-command-line](steps/faz-35/06-from-the-command-line.md) | pending | |
| [07-a-history-that-tells](steps/faz-35/07-a-history-that-tells.md) | pending | |
| [08-phase-35-close](steps/faz-35/08-phase-35-close.md) | pending | |

## Latest handoff notes

### faz-35/02 — done (bb7b9cf)

- What: `packages/ui/src/app/small-picture.tsx` (`SmallPicture`, `offerSmall`) makes and shows the small version; core `files/service.ts` (`putSmall`, `download` with `small`), `smallKey` in `store.ts`, `records.changeable`; `PUT …/files/<field>/<file id>/small`, `GET …?small=1`.
- Next step uses: `<SmallPicture object id field file multiple alt className>` for any picture of a record.
- Run: `node scripts/ui-pictures.mjs` (24 cards with photos of 4 MB on a phone: 100 MB before, 0.51 MB now).
- Decision: D-346 (the browser makes it, no library; first one stays; not in the take-out of an organisation).
- Files are sent with an ETag now: a picture is loaded again only when it changed.
- Open: pictures that only readers see stay large until somebody who may change the record looks; dashboards' image and gallery blocks show the picture itself.
- The `unread` case of `scripts/breaks.mjs` failed by chance: it now measures what the process holds (96 MB; 5168 without the limits), not its RSS.

### faz-35/01b — done (75c768e)

- What: `when: stopped` of a select or bool signal (spec signals.ts `isChoice`, core alerts.ts `bad`, notice says the value first); silencing the alerts of a record: core live/silence.ts (`createSignalSilence`), table `sd_core.signal_silence` (schema 36), `/<object>/<id>/_silence`, ui app/silence.tsx (`RecordSilence`, `SilenceMenu` shared with watches), model/silence.ts
- For the next step: nothing of this is needed for 02 (small pictures)
- Run: `npx vitest run packages/core/src/live packages/server/src/silence.test.ts packages/ui/src/app/silence.test.tsx`
- Decision: D-345: who is told may silence, all signals of the record together; what still lasts afterwards is told then
- Open: signals without `of` have no record and cannot be silenced; who silenced a record is seen on its page only, not beside its value on other pages

### faz-35/01a — done (f8e356a)

- What: `>field` as a limit of alerts and of a signal block's marks: spec marks.ts (`limitField`, `limitOf`), core alerts.ts (`askLimits`, `judge`), records `numbers()`, ui signal-values.ts (marks of each key); `decimals` of a decimal signal; studio limit-value.tsx (`LimitValue`, `limitFields`)
- For the next step: a rule is judged in `judge()` / `bad()` of alerts.ts, the place for values of a choice; `opened`/`due` say what is told, the place for what is muted
- Run: `npx vitest run packages/core/src/live packages/cli/src/workshop.test.ts`
- Decision: 01 is split into 01a and 01b (alerts for choices and yes/no, muting); D-344
- Open: a changed limit counts within 30 s for alerts; SG007 (`back` looks like a value) does not look at limits from a field

## Tried and dropped
- (none)
