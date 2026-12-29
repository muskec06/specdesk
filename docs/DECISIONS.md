# Lasting decisions

Every session reads this. It says what binds today, by topic; the numbers lead to the full text with its reason in
[history/decisions-archive.md](history/decisions-archive.md) (`grep "D-176 " docs/history/decisions-archive.md`). Read the
full text of a decision before you change what it covers.

**New ones** go to the end of this file as one line: `D-NNN | date | step | decision | reason`. A changed decision is not
deleted there; "→ changed by D-MMM" is added. The last step of a phase moves the lines to the archive and works them in here.

## Ground

- TypeScript throughout, Node 22, pnpm workspace; PostgreSQL only, PGlite in tests; Fastify; React + Vite + Tailwind + Radix, no component library (D-001, D-003 to D-005, D-041).
- The spec is YAML, checked with Zod; screens read it at run time, nothing is generated. Logic is in TypeScript hooks named by the spec (D-002, D-005, D-064).
- AGPL-3.0-or-later, outside help by CLA. New dependencies: permissive or MPL-2.0 only, `scripts/licenses.mjs` checks it. What is small we write ourselves: OIDC, metrics, tracing, xlsx, QR, time codes (D-007, D-159, D-161, D-162, D-171, D-261, D-266, D-312).
- Everything in the repository is English, chat with the user Turkish; screens TR and EN (D-012). No runbrief (D-009). Tests run here or on GitHub (D-011).
- Release, image, npm, hosting and paid services are the user's decisions; no `v*` tag without them (D-132, D-168, D-174).
- Agents never change real data by themselves: they propose, a person approves (D-176, D-183, D-193). Own PGlite databases are free.

## Spec and check

- Files: `app.yaml`, `objects/<object>.yaml`, `views/<object>.yaml`, `views/_app.yaml`, `hooks/`, `components/`; the file name is the object's name (D-014, D-052, D-054). Text form first, a browser only at night (D-006, D-044).
- Errors: `file:line CODE message` and a one-line hint, all in one pass; `check` prints 20 and a summary (D-013, D-015). Hooks and components are read as text there, never run (D-070, D-151).
- A plain text is in the first language of the app; a missing language is a warning (D-115, D-237). Users have one time zone per app, stored times are UTC; a day in a filter is the whole day there (D-240, D-246).
- One query language for API, lists, filters, rules, permissions; `$user`, `$now`, `$today` are resolved where the query runs (D-031, D-036, D-194). One expression language for formulas and conditions; empty stays empty (D-063, D-065).
- Paths go over at most two links: `fetch`, `where`, reports, prints, lists (D-278, D-285, D-286). They are no way to sort or filter.
- Stored values that follow others: `count`/`sum` (D-279), `fetch` with `live: true` (D-284); no new version, history or hook of the record that follows. Rules between fields are `checks`, not constraints; old records that break them stay (D-283, D-289). `pattern` has a matcher of its own that reads once (D-306).
- Packages: `use:` in app.yaml, looked up in the app, node_modules, then the bundled ones (D-125 to D-127).

## Data

- Own thin SQL layer, no ORM (D-017). Migrations compare with the last applied schema; renames only by `renamed_from`; what destroys has to be allowed; all or nothing; upgrades are tested on a real old database (D-018, D-024, D-166).
- Every query filters `tenant_id` in the data layer, no row-level security (D-020, D-033). Ids are UUIDv7; decimals travel as strings (D-022, D-025, D-038).
- A write: check → fetch → compute → `before_save` → write → `after_save`, one transaction. What a hook changes is checked like typed values; every `ctx` call belongs to the write; an update without `version` locks the record (D-071, D-198, D-201, D-235).
- `Ctx` without `roles` is trusted code of the app (D-034). Everything that writes goes through the record service.
- History: one row a change, chained per record; code that changes audit rows goes through `rewriteAudit`, tests that write SQL call `sealAudit` (D-035, D-325).
- Files are noted before they are saved: `withFiles`, `noteGoing` (D-326). Deleted records keep their files and can come back (D-227).
- Imports: all or nothing, dry run is the same run rolled back; an import can be taken back with the rights of who does it (D-106, D-259, D-260). Moved records have computed ids, a second run finds them (D-303).
- Several currencies: the object says which field and date count; rates are ordinary records (D-248). A correction of a closed record is a new one named `<old>-N` (D-250).
- Search: `q=` is substrings of the search fields, with a pg_trgm index where there is one (D-186, D-202). Lists sorted by `created_at` leave out NULLS LAST for the index (D-234).

## Rights

- Roles add up; `only: own` and `where` narrow a role; one function makes the SQL (`rowCondition`), one decides in memory (`allows`), a test compares them (D-030, D-034, D-195). A record out of sight looks not found.
- `read`/`write` on fields: `modelFor(model, roles)` is the app as a caller sees it; an unreadable field answers as unknown. Leaks through formulas, titles, notices are spec errors, not run-time rules (D-196, D-231, D-313).
- API keys: `withinLimits` decides their object limits everywhere; nothing that outlives or widens a key can be done with one (AU014) (D-141, D-230). A new key way in needs its rate counted (D-142, D-334).
- Everything to do with who gets in needs a session confirmed in the last ten minutes (D-273). The second step needs `SECRET_KEY` (D-266).
- Every route stands in the OpenAPI description and is asked by a stranger, a member without rights and an admin of another organisation (D-275).
- Public forms write as a role that only creates (D-232, D-280). Mails to outsiders are turned on by an admin and limited (D-264, D-277, D-282).
- Pages have a strict CSP; writes from other sites are refused; hook errors are logged, not shown (D-170, D-171).
- Personal data: `personal: true` marks it, erasing also takes it out of history, mails and files (D-268 to D-270).

## Server

- Errors `{errors: [{target, code, message, hint}]}`; PATCH needs the version (D-032, D-037). The browser puts codes in words (`say-error.ts`); each new code needs some (D-281). Notices are stored in English and worded where they are read (D-288).
- Several processes share one database without sticky sessions: limits and counters in PostgreSQL, one advisory lock for migrations, jobs leased (D-078, D-163). They hear each other by LISTEN/NOTIFY (D-181).
- Mails and webhooks go through the outbox, queued in the transaction of the write (D-139, D-140). Jobs of the platform are `SystemJob`s named `sd:*` (D-160).
- `/_live` carries ids of changes and, for signals, values; a client that does not read gets the newest later, not all (D-182, D-330, D-334).
- Signals are kept in memory only, the newest of each key; the greater text wins at the same time; at most 5000 keys an organisation (D-322, D-328, D-329, D-333). Their `alerts` tell once when it begins and once when it is over: who writes the row in `sd_core.signal_alerts` first tells; no job, no lease; past twelve notices an hour they are gathered (D-340, D-343).
- Bounds are part of a design: checks of typed values take linear time (D-233), ranges, groups and measures have a most (D-300, D-313). A lost connection is 503, a full disk 507 (D-326). Answers on their way are counted in bytes for a person and an organisation, who takes nothing is cut off, eight requests of a person are in work at once; the time of a statement belongs to the request, not to the connection, and jobs have none (D-342). A PGlite folder is one process's; `<folder>.lock` says whose (D-343).
- Workflows: transitions are the only way to change the state; approvals count for one version of the record and one person once, `not_by` looks at the history; a stand-in acts with the rights of who is away (D-072, D-073, D-253 to D-255, D-318, D-327).

## Screens

- View models without a framework; React draws them, the text form prints them; data by a `DataSource` (D-042, D-045). List state is the query string in the address (D-048).
- Budget: 240 KB gzip at the start, 20 KB a later screen, 90 KB the studio; what is seldom needed is a `lazyPage` part, fetched `ahead()` where a click must not wait (D-247, D-291, D-323, D-335).
- The look: tokens from `theme`, 36 px controls and 44 on touch, colours by meaning only with a word beside them; green and red for a change only with `better` (D-146, D-203, D-224, D-226). Icons are a fixed list copied from Lucide (D-203).
- Phones get their layout without spec keys (D-204). Motion only on entering, none when asked not to (D-155).
- Open forms are never redrawn under somebody's hands (D-182). No timer takes "Undo" away (D-228).
- Offline: reading is opt-in, only new records are written (D-206, D-256). API answers are never in the service worker's set (D-205).
- App components are two files, a required text form and a view; types and shims only from `@specdesk/ui`; one that edits says `edits`; addresses come from `ctx.href`, which gives none where the reader may not go (D-151 to D-153, D-324, D-332, D-339).
- One table model for a report on screen, in text, CSV, Excel, mail; totals are queries, not sums of cells (D-295, D-297). Marks have one meaning everywhere; against peers they compare with the median, from five values on (D-298, D-299, D-338). Labels are laid out once in millimetres for page, PDF and ZPL; ZPL was never tried on a printer (D-319, D-341). A draft goes by states or a condition every reader can read (D-336). A card shows the picture that was named or none (D-337).
- Charts: at most eight parts, the rest together, ranked on the server; a click stands in the address (D-294, D-307 to D-309, D-320, D-321).

## Studio and agents

- The studio writes the same files by the same patcher and check as MCP; only with `--studio`, admin only (D-091, D-092). Every spec key has a field there or a reason in `studio-coverage.test.ts`; names of keys in `studio-names.ts` (D-209, D-238, D-241).
- Its preview is the real API of the unsaved spec, reads only, without the app's code (D-242).
- CLI and MCP give the same short text (D-081, D-082). `spec_write` refuses to drop pages or views without `replace` (D-169). Unknown arguments are refused by name (D-220). Limits: guide 4 KB, tool list 5 KB, each `schema` topic its own.
- Evals: a brief, checks by the harness, a replay for every task; models run as subagents through `agent-cli`; paid runs only with the user's consent (D-080, D-088, D-090, D-143).

## New since the last phase

| No | Date | Step | Decision | Reason |
| --- | --- | --- | --- | --- |
| D-344 | 2026-12-29 | faz-35/01a | A limit of an alert or a mark of a signal may name a number field of its record (`>max_temperature`); none in the record, no limit. The server reads the limits by one query at most every 30 s, new keys at the next look, never as a value comes. Roles told must read the field; for a person told by a link the notice leaves the limit out. `decimals` only shows, it does not round what is kept or judged | Each machine has its own limit, and values come far more often than limits change |
| D-345 | 2026-12-29 | faz-35/01b | `when` of a choice or yes/no signal is the value it waits for. Who is told of a record (role or named person) may silence its alerts for 4 hours to 30 days, all signals together, signed in and not by a key; the page of the record says who and until when. Nothing is told then, neither begin nor end; what still lasts afterwards is told, if it was not told before | At the machine nobody needs its notices, and all others have to see that it is quiet by choice |
| D-346 | 2026-12-29 | faz-35/02 | The browser makes the small version of a picture (640 px, WebP or JPEG, 80 KB at most), at the upload or when somebody who may change the record first loads it large; no library on the server. It is stored under the key of the picture with `-small` and nowhere else named: read with the rights of the picture, deleted with it, in whole backups, not in the take-out of an organisation. The server tells its kind by the first bytes; the first one stays | A library for pictures has native parts (D-007). A false small one could mislead, so only who could replace the picture may give it. Pictures only readers look at stay large |
| D-347 | 2026-12-29 | faz-35/03a | Lists and counts take four operators more: `[was]` and `[never]` (states of the workflow's field, by the history) and `[weekday]`, `[hour]` (parts of a date on the app's clock). Views, row rules and conditions of the spec refuse them. Of each funnel step those that got to no later one are told apart by `final`: still open or ended otherwise; a record that went back stays with its furthest step | A number leads only somewhere when a filter names the same records, by the same question to the history. A rule is also asked of one record without its history |
| D-348 | 2026-12-29 | faz-35/03b | `chart: funnel` (`steps`) and `scatter` (`x`, `y`) of a report count its records by themselves, whatever `group_by` says; not with a filter on child rows. Their numbers go on a second sheet in Excel, the steps under the table of the email. Who may not read their fields gets the report without the chart | A funnel asks the history and a dot is a record: neither is in the table, so a file without them would lack what is on the screen |
| D-349 | 2026-12-29 | faz-35/04 | `marks` stand on `bar` and `hbar` of a page, not with `stack` or `beside`. Peers are all groups of the chart, also those it leaves out (one more question to the server; not above 200 groups); of a signal the bars on the page that are not old. `watch` takes peers as a warning; the median is of the same look, `back` in the unit of the number; a report cut short changes nothing that is open | The ten largest say nothing of what is usual; a sensor that fell silent would move the median by an old value |
| D-350 | 2026-12-29 | faz-35/05 | `roles` of a view work like those of a page (faz-20/03): `modelFor` leaves it out, so menu, tabs, links, address, report, export, PDF, sending and calendar feed do as if it were not there. Not on a `form` nor on `list`: without them the app would make its own with every field. The plain print stays for who has no print. Rules by email still send any print | One place decides what a person sees; a right on records would need a second kind of permission |
| D-351 | 2026-12-29 | faz-35/06 | `data transition`, `data attach` and `render --text` take `--server <url>` with an API key in `SPECDESK_TOKEN` in place of a database and a user: the screens come from the REST API, as in the browser. `--as`, `/admin` and `/_account` still need a database. `data insert` and `update` stay out: import and MCP have them. | A PGlite folder is open in one program; an agent beside a running server wrote curl by hand |
| D-352 | 2026-12-29 | faz-35/07 | A system job looks at the histories of each organisation every night (02:41, clock of the app) and keeps the result in `history_checks` (platform schema 37): when, how many, the first 200 that do not fit. Admins get one notice per record that is new there; the organisation screen shows it. No button to look now: `db verify` does. | Half a million entries take 6 s; whoever changes the database could also change this result, as D-325 says of the hashes |
