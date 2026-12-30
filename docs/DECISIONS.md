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
- Paths go over at most two links: `fetch`, `where`, reports, prints, lists (D-278, D-285, D-286). Filters go over as many, a linked record out of sight counts as none (D-355, D-362); nothing sorts over a link.
- Stored values that follow others: `count`/`sum` (D-279), `fetch` with `live: true` (D-284); no new version, history or hook of the record that follows. Rules between fields are `checks`, not constraints; old records that break them stay (D-283, D-289). `pattern` has a matcher of its own that reads once (D-306).
- Packages: `use:` in app.yaml, looked up in the app, node_modules, then the bundled ones (D-125 to D-127).

## Data

- Own thin SQL layer, no ORM (D-017). Migrations compare with the last applied schema; renames only by `renamed_from`; what destroys has to be allowed; all or nothing; upgrades are tested on a real old database (D-018, D-024, D-166).
- Every query filters `tenant_id` in the data layer, no row-level security (D-020, D-033). Ids are UUIDv7; decimals travel as strings (D-022, D-025, D-038).
- A write: check → fetch → compute → `before_save` → write → `after_save`, one transaction. What a hook changes is checked like typed values; every `ctx` call belongs to the write; an update without `version` locks the record (D-071, D-198, D-201, D-235).
- `Ctx` without `roles` is trusted code of the app (D-034). Everything that writes goes through the record service.
- History: one row a change, chained per record; code that changes audit rows goes through `rewriteAudit`, tests that write SQL call `sealAudit` (D-035, D-325). Every night a job looks whether it still fits and tells the admins (D-352). Conditions on the history (`[was]`, `_reached`) look only where the reader sees it (D-347).
- Files are noted before they are saved: `withFiles`, `noteGoing` (D-326). Deleted records keep their files and can come back (D-227). The browser makes the small version of a picture (D-346).
- Imports: all or nothing, dry run is the same run rolled back; an import can be taken back with the rights of who does it (D-106, D-259, D-260). Moved records have computed ids, a second run finds them (D-303). Records from before `naming` get numbers only by `db number`; on the command line a title stands for a record (D-354).
- Several currencies: the object says which field and date count; rates are ordinary records (D-248). A correction of a closed record is a new one named `<old>-N` (D-250).
- Search: `q=` is substrings of the search fields, with a pg_trgm index where there is one (D-186, D-202). Lists sorted by `created_at` leave out NULLS LAST for the index (D-234).

## Rights

- Roles add up; `only: own` and `where` narrow a role; one function makes the SQL (`rowCondition`), one decides in memory (`allows`), a test compares them (D-030, D-034, D-195). A record out of sight looks not found.
- `read`/`write` on fields: `modelFor(model, roles)` is the app as a caller sees it; an unreadable field answers as unknown. Leaks through formulas, titles, notices are spec errors, not run-time rules (D-196, D-231, D-313). `roles` of a page or view hide it, not its data: look views up in that model (D-350).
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
- Signals are kept in memory only, the newest of each key; the greater text wins at the same time; at most 5000 keys an organisation (D-322, D-328, D-329, D-333). Their `alerts` tell once when it begins and once when it is over: who writes the row in `sd_core.signal_alerts` first tells; no job, no lease; past twelve notices an hour, counted for all servers in `signal_notices`, they are gathered (D-340, D-343, D-357). A limit may be a number field of the record (D-344); only who sees all alerting values of a record silences them (D-345); one without `of` is silenced key by key, on the page (D-357).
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
- One table model for a report on screen, in text, CSV, Excel, mail; totals are queries, not sums of cells (D-295, D-297). Marks have one meaning everywhere; against peers they compare with the median, from five values on (D-298, D-299, D-338). Labels are laid out once in millimetres for page, PDF and ZPL; ZPL was never tried on a printer (D-319, D-341). A draft goes by states or a condition every reader can read (D-336). A card shows the picture that was named or none (D-337). A report draws a funnel or scatter of its records beside its table (D-348); bars on pages take marks too (D-349). A report on paper is laid out from the same model: upright, across, smaller, then in parts (D-356). Long texts go through `long-text.ts` before pdfkit measures them (D-358).
- Charts: at most eight parts, the rest together, ranked on the server; a click stands in the address (D-294, D-307 to D-309, D-320, D-321).

## Studio and agents

- The studio writes the same files by the same patcher and check as MCP; only with `--studio`, admin only (D-091, D-092). Every spec key has a field there or a reason in `studio-coverage.test.ts`; names of keys in `studio-names.ts` (D-209, D-238, D-241).
- Its preview is the real API of the unsaved spec, reads only, without the app's code (D-242).
- CLI and MCP give the same short text (D-081, D-082). `spec_write` refuses to drop pages or views without `replace` (D-169). Unknown arguments are refused by name (D-220). Limits: guide 4 KB, tool list 5 KB, each `schema` topic its own. `data transition`, `data attach` and `render` work at a server with a key, without its database (D-351). A workflow can be drawn in one line, `a > name:b | c, b > d` (D-353).
- Evals: a brief, checks by the harness, a replay for every task; models run as subagents through `agent-cli`; paid runs only with the user's consent (D-080, D-088, D-090, D-143).

## New since the last phase

| No | Date | Step | Decision | Reason |
| --- | --- | --- | --- | --- |
| D-359 | 2026-12-30 | faz-37/01 | A name the app makes itself (no label) is a text to translate, at the path its label would have; `i18n import` writes the label in both languages. IN002 counts them, one line a language, own files only. A list view called `list` is a word of the platform (List, Liste). Options that are numbers or currencies are no words. The text form writes a step as `Label [name] -> State`. | A second language had English words nobody was told of; a warning for each would bury the rest |
| D-360 | 2026-12-30 | faz-37/02 | `footer` and `sign` (1 to 4 labels) of a report stand on paper only, after the table and never without its last line; the text form names them. The paper is the app's (`paper: Letter`), not of a view; who prints may choose another. Subtotals go into the text form, not into CSV and Excel. | A signature alone on a page says nothing; an office has one paper; rows of sums in a file are counted twice by who works on with it |
| D-361 | 2026-12-30 | faz-37/03 | One record is written from the command line as values in JSON, by the rights of a user or a key; silencing stays with a signed-in person, also at a database, and the command only says where. An upsert that would leave a record as it is, is taken back: hooks run, then nothing of the row stays. | A key has no name others could ask; a nightly file with the same rows filled the history with versions that say nothing |
| D-362 | 2026-12-30 | faz-37/04 | Filters go over two links as well (changes D-355); a page filter reads the same paths. A text field makes a choice of the values the reader finds in the records of its objects, the 50 most frequent, asked anew with the page; any other value works in the address. `$week`, `$month`, `$quarter`, `$year` are first days, moved by whole periods (`$month-1`), in filters and rules, not in expressions. | Whatever a chart can group by then leads to its records, with one rule for all paths; a unit after the number (`$month-7d`) would be no start of anything |
| D-363 | 2026-12-30 | faz-37/05 | A workflow that is there is changed by its line (extends D-353): one function of the spec package makes a patch of it for the command line and the studio. A step is known by its name, or without one by the state it leads to; a renamed step is a new one. Options that go while records have them, deleted ones too, are refused with their number (MG014), also with `--allow-destructive`. | The line says states and ways only, so all else must stay or be named as gone; moving records is a decision of people, and a deleted record can come back |
| D-364 | 2026-12-30 | faz-37/06 | `GET /_silences` tells of signals with `of` as well (extends D-357): the silenced records a reader may read, with `told: false`, because a record is silenced on its own page, where all its values stand. Bars ask first which key, `All shown here` stands at the top. | One question for a page, whatever its blocks show; a menu that silences ten at one touch silenced nine too many |
