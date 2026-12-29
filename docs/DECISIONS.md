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
- Signals are kept in memory only, the newest of each key; the greater text wins at the same time; at most 5000 keys an organisation (D-322, D-328, D-329, D-333).
- Bounds are part of a design: checks of typed values take linear time (D-233), ranges, groups and measures have a most (D-300, D-313). A lost connection is 503, a full disk 507 (D-326).
- Workflows: transitions are the only way to change the state; approvals count for one version of the record and one person once, `not_by` looks at the history; a stand-in acts with the rights of who is away (D-072, D-073, D-253 to D-255, D-318, D-327).

## Screens

- View models without a framework; React draws them, the text form prints them; data by a `DataSource` (D-042, D-045). List state is the query string in the address (D-048).
- Budget: 240 KB gzip at the start, 20 KB a later screen, 90 KB the studio; what is seldom needed is a `lazyPage` part, fetched `ahead()` where a click must not wait (D-247, D-291, D-323, D-335).
- The look: tokens from `theme`, 36 px controls and 44 on touch, colours by meaning only with a word beside them; green and red for a change only with `better` (D-146, D-203, D-224, D-226). Icons are a fixed list copied from Lucide (D-203).
- Phones get their layout without spec keys (D-204). Motion only on entering, none when asked not to (D-155).
- Open forms are never redrawn under somebody's hands (D-182). No timer takes "Undo" away (D-228).
- Offline: reading is opt-in, only new records are written (D-206, D-256). API answers are never in the service worker's set (D-205).
- App components are two files, a required text form and a view; types and shims only from `@specdesk/ui`; one that edits says `edits` (D-151 to D-153, D-324, D-332).
- One table model for a report on screen, in text, CSV, Excel, mail; totals are queries, not sums of cells (D-295, D-297). Marks have one meaning everywhere (D-298, D-299). Labels are laid out once in millimetres (D-319).
- Charts: at most eight parts, the rest together, ranked on the server; a click stands in the address (D-294, D-307 to D-309, D-320, D-321).

## Studio and agents

- The studio writes the same files by the same patcher and check as MCP; only with `--studio`, admin only (D-091, D-092). Every spec key has a field there or a reason in `studio-coverage.test.ts`; names of keys in `studio-names.ts` (D-209, D-238, D-241).
- Its preview is the real API of the unsaved spec, reads only, without the app's code (D-242).
- CLI and MCP give the same short text (D-081, D-082). `spec_write` refuses to drop pages or views without `replace` (D-169). Unknown arguments are refused by name (D-220). Limits: guide 4 KB, tool list 5 KB, each `schema` topic its own.
- Evals: a brief, checks by the harness, a replay for every task; models run as subagents through `agent-cli`; paid runs only with the user's consent (D-080, D-088, D-090, D-143).

## New since the last phase

| No | Date | Step | Decision | Reason |
| --- | --- | --- | --- | --- |
| D-335 | 2026-12-28 | faz-34/01 | This file is a digest by topic, the archive has every decision in full. The studio's budget goes from 100 to 90 KB gzip: view and page editors are parts of their own, fetched when the studio opens. `ui-access` and `ui-second-step` run in the other browser job of the night | 160 KB of decisions were read by nobody in one go; the studio had 2 KB left; one job took more than twice as long as the other |
| D-336 | 2026-12-28 | faz-34/02 | `draft: {states, where}`: a state or the condition is enough. The condition is asked of the record in hand, not of the server, so it takes no `like`; a role that may read the record but not a field of the condition is an error of the spec. Labels still have no draft (D-319) | A second question would be missing without a network, and a print that keeps silent for some readers is worse than none; the filter language has no "or" |
| D-337 | 2026-12-29 | faz-34/03 | `cards.picture` names an attachment field of the record or over one link; the named one stands alone, without falling back to the record's own first picture. Over a link files are allowed nowhere else | A fall back would mix pictures of two kinds in one list, and its absence would tell which record a reader may not see |
| D-338 | 2026-12-29 | faz-34/04 | `marks: {below_peers: 20%, above_peers: 20%}` on a measure of a report: a warning, that far from the median of the same column, of the same first group with two groups, of the same column of a cross table. From 5 values on; not in a report cut short, not beside `running`. A worse fixed limit goes first. The rule stands in the note of the report, so every form has it | Always a warning: to stand out is a reason to look, not yet good or bad. The median is not moved by the very number that stands out; of few or missing numbers nobody can say what is usual |
| D-339 | 2026-12-29 | faz-34/05 | `ctx.href(to, id?)` takes the names of the spec (`machine`, `machine?hall=north`, `page:home`) and gives no address where the reader may not open it; `Link` opens addresses of the app only and shows its text alone otherwise. The text form gives addresses of lists and pages, records by their title | An address built by hand misses the rights and breaks quietly; what comes with a record cannot lead elsewhere; ids in a text cost tokens and say nothing |
| D-340 | 2026-12-29 | faz-34/06 | `alerts` of a signal: `{when, for, back, to}` or `{silent, to}`. Every server follows the values it hears in memory; who writes the row of `sd_core.signal_alerts` (schema 35) first tells, in the same transaction. No job and no lease. It is over after it was well for as long as it had to last. Before telling, a server asks the others and must hear its own question. Limits are fixed numbers, not a field of the record | A job runs once a minute at best and writes a row each time; a lease could be held by a server that no longer hears the others and would call all sources silent. The times in the row are those of the values, so a server that lags cannot tell an old story again |
| D-341 | 2026-12-29 | faz-34/07 | A label with `paper` as ZPL: the layout of the PDF in dots of 203 or 300 dpi. The printer draws text (`^A0`, UTF-8), Code 128 and QR itself; a line with letters beyond Latin and Windows-1252 goes as a picture (`^GF`) of the font of the PDF. Lines are cut where the PDF cuts them. A code whose module would be under the least size is refused (DA024), not left out. Only a PDF or ZPL file: nothing is sent to a printer | Text and codes of the printer are sharp and short, but its font has no Greek or Arabic; a module of a broken number of dots reads badly. A roll of labels without their codes is found too late. Not tried on a printer: made from the published language and read back in the tests |
| D-342 | 2026-12-29 | faz-34/08 | Answers under way are counted in bytes until the connection has taken them: 32 MB a person, 128 MB an organisation, for each server; one answer alone may be larger, an export counts 4 MB. Over it: 429 AP009. Nothing taken for 30 s, noticed after 60 at the latest: the connection is ended. Eight requests of a person are in work at once, the others wait in a line. The time of a statement goes with the request, not with the connection (`withTimeLimit`): 30 s, ten times that for long work, none for jobs, upgrades and the command line; `QUERY_TIMEOUT` sets it. Not on PGlite, which cannot stop a statement | A number of requests says nothing about memory: 150 answers of 8 MB held 4.2 GB, small ones nothing. A line instead of a refusal, as a page may well ask for twenty things. `statement_timeout` for the whole pool would also stop upgrades and nightly jobs |
