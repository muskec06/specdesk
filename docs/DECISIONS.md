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
- Everything in the repository is English, chat with the user Turkish; screens TR and EN (D-012). No runbrief (D-009). Tests run here or on GitHub (D-011); `pnpm test:changed` picks those a change can touch by a graph of its own, all of them run before a push (D-366).
- Taken for 0.3.0: AGPL, image on GHCR, tarball and no npm, docs on GitHub Pages (D-407). Hosting, paid services and every `v*` tag stay the user's decisions (D-132, D-168, D-174). What comes after 0.3.0 is decided by a pilot with real work, no further acceptance run (D-407).
- Agents never change real data by themselves: they propose, a person approves (D-176, D-183, D-193). Own PGlite databases are free.

## Spec and check

- Files: `app.yaml`, `objects/<object>.yaml`, `views/<object>.yaml`, `views/_app.yaml`, `hooks/`, `components/`; the file name is the object's name (D-014, D-052, D-054). Text form first, a browser only at night (D-006, D-044).
- Errors: `file:line CODE message` and a one-line hint, all in one pass; `check` prints 20 and a summary (D-013, D-015). Hooks and components are read as text there, never run (D-070, D-151); hooks are compiled in memory against the fields of the spec, a warning (HK005, D-374). A part that cannot be read is taken away alone, and what it leaves missing is not told (D-371).
- A plain text is in the first language of the app; a missing language is a warning, in hooks too (D-115, D-237); names of roles are `role_labels` (D-376); names the app makes itself are texts to translate too (D-359). Users have one time zone per app, stored times are UTC; a day in a filter is the whole day there (D-240, D-246).
- One query language for API, lists, filters, rules, permissions; `$user`, `$now`, `$today` and first days such as `$month-1` are resolved where the query runs (D-031, D-036, D-194, D-362). One expression language for formulas and conditions; empty stays empty (D-063, D-065); a line reads its record as `<object>.<field>` (D-390). A whole number beside a date is days (D-379); `weekday` is 1 on Monday (D-380); times add minutes, days add months, a shorter month ends with its last day, and hooks have the same calendar (D-393). A default that starts with `=` follows its fields until another value is typed: the value itself tells, no mark is stored; a line of a table sent back as it was goes on following (D-382, D-383).
- Paths go over at most two links: `fetch`, `where`, reports, prints, lists (D-278, D-285, D-286). Filters go over as many, a linked record out of sight counts as none (D-355, D-362); nothing sorts over a link.
- Stored values that follow others: `count`/`sum` (D-279), `fetch` with `live: true` (D-284); no new version, history or hook of the record that follows. Rules between fields are `checks`, not constraints; old records that break them stay (D-283, D-289). Rules about other records are `none` there: asked at the save behind a lock on its values or on the pair of objects, records out of sight count and are never named; with `on` they go on where the step led (D-381, D-386). `pattern` has a matcher of its own that reads once (D-306).
- Packages: `use:` in app.yaml, looked up in the app, node_modules, then the bundled ones (D-125 to D-127).

## Data

- Own thin SQL layer, no ORM (D-017). Migrations compare with the last applied schema; renames only by `renamed_from`, which takes along all the platform keeps under the name, in the transaction of the migration; what a change does to records is counted before it (D-387, D-388, D-392); what destroys has to be allowed; all or nothing; upgrades are tested on a real old database, and between random pairs of specs (`fast-check`, a dev dependency; D-018, D-024, D-166, D-369). Options that go while records have them are refused with their number (D-363), or moved with the schema in one transaction (`db apply --move --fill`, D-377), in a multiselect too, where the others stay (D-385); a studio is told values of its own tenant only (D-365). `db move` moves records out of an option that goes, or fills an empty field, for all organisations, with a line of history and no hook (D-372).
- Every query filters `tenant_id` in the data layer, no row-level security (D-020, D-033). Ids are UUIDv7; decimals travel as strings (D-022, D-025, D-038).
- A write: check → fetch → compute → `before_save` → write → `after_save`, one transaction. What a hook changes is checked like typed values; every `ctx` call belongs to the write; an update without `version` locks the record (D-071, D-198, D-201, D-235). `before_save` and the hook of a transition change `doc`; their record is written after them (D-373). Hooks ask the platform, not the machine, for time, chance, files and the network (HK003, an error; it finds mistakes, not malice; D-367). `hooks/_types.d.ts` is made from the spec for the compiler and the editor only (HK004 warns; D-368). Code runs a step with `ctx.records.transition`: states, `if` and `require` hold, roles, approvals and `not_by` are not asked; the same record 50 times in a chain of hooks is a circle (D-399).
- `Ctx` without `roles` is trusted code of the app (D-034). Everything that writes goes through the record service: `records.ts`, put together from `record-*.ts` by what they do; no source file over about 1,200 lines (D-391).
- History: one row a change, chained per record, with the changed rows of tables (D-389), each with its first link or text on both sides to say which it is (D-398); code that changes audit rows goes through `rewriteAudit`, a new name through `renameAudit`, tests that write SQL call `sealAudit` (D-035, D-325). Every night a job looks whether it still fits and tells the admins (D-352). Conditions on the history (`[was]`, `_reached`) look only where the reader sees it (D-347). What people saved keeps its text when a field or an option goes; it is read with what still fits, and each place says what is gone (D-394).
- Files are noted before they are saved: `withFiles`, `noteGoing` (D-326). Deleted records keep their files and can come back (D-227). The browser makes the small version of a picture (D-346).
- Imports: all or nothing, dry run is the same run rolled back; an import can be taken back with the rights of who does it (D-106, D-259, D-260). Moved records have computed ids, a second run finds them (D-303). A row that changes nothing, for the platform and not only for who imports, leaves its record alone: no version, no history (D-361); so do `data update` and `PATCH ?same=keep` (D-372). Records from before `naming` get numbers only by `db number`; on the command line a title stands for a record (D-354).
- Several currencies: the object says which field and date count; rates are ordinary records (D-248). A correction of a closed record is a new one named `<old>-N` (D-250); `copy: false` counts for copies and records that repeat, not for corrections (D-396).
- `belongs: true` on one link makes a record a part: locked, deleted, restored and corrected with that one. What live records have a required link to is not deleted (DA025; D-403). Parts of a correction are copied as rows: owner, state and who did what stay, no hook, rule or email; `check` refuses a `unique` the copies would break (SD063; D-406).
- Search: `q=` is substrings of the search fields, with a pg_trgm index where there is one (D-186, D-202). Lists sorted by `created_at` leave out NULLS LAST for the index (D-234).

## Rights

- Roles add up; `only: own` and `where` narrow a role; one function makes the SQL (`rowCondition`), one decides in memory (`allows`), a test compares them (D-030, D-034, D-195). A record out of sight looks not found.
- `read`/`write` on fields: `modelFor(model, roles)` is the app as a caller sees it; an unreadable field answers as unknown. Leaks through formulas, titles, notices are spec errors, not run-time rules (D-196, D-231, D-313). `roles` of a page or view hide it, not its data: look views up in that model (D-350).
- The same on columns of a table: rows are saved whole, a column somebody may not set stays as stored (row by id, else the same in all they may set), a proposal keeps what it does not mention of such columns. History of fields that have gone: administrators only (D-402).
- A row rule may start in a table or in the parts of the record, one row is enough; "their own rows only" is a part with a rule of its own, table rows are not masked (D-404). The rows may hang on a linked record, three steps at most; a rule about the records of its own object is for reading only (D-408).
- API keys: `withinLimits` decides their object limits everywhere; nothing that outlives or widens a key can be done with one (AU014) (D-141, D-230). A new key way in needs its rate counted (D-142, D-334).
- Everything to do with who gets in needs a session confirmed in the last ten minutes (D-273). The second step needs `SECRET_KEY` (D-266).
- Every route stands in the OpenAPI description and is asked by a stranger, a member without rights and an admin of another organisation (D-275).
- Public forms write as a role that only creates (D-232, D-280). Mails to outsiders are turned on by an admin and limited (D-264, D-277, D-282).
- Pages have a strict CSP; writes from other sites are refused; hook errors are logged, not shown (D-170, D-171).
- Personal data: `personal: true` marks it, erasing also takes it out of history, mails and files (D-268 to D-270).

## Server

- Errors `{errors: [{target, code, message, hint}]}`; PATCH needs the version (D-032, D-037). The browser puts codes in words (`say-error.ts`); each new code needs some (D-281); `text` says it in the language of the person, `message` is for programs (D-375). Notices of the platform are stored in English and worded where they are read (D-288); those of the app keep every language with the values they name, a linked title or field only for who may read it now (D-370, D-373, D-379). The history names steps and options that went by their last label (`sd_core.old_names`); an email leaves in the member's language only when subject and text both have it (D-371).
- Several processes share one database without sticky sessions: limits and counters in PostgreSQL, one advisory lock for migrations, jobs leased (D-078, D-163). They hear each other by LISTEN/NOTIFY (D-181).
- Mails and webhooks go through the outbox, queued in the transaction of the write (D-139, D-140). Jobs of the platform are `SystemJob`s named `sd:*` (D-160). A notice whose day passed more than a week before its record came does not go by itself: commands count those of 90 days, `jobs run reminders --since` sends them; an email takes the language of a member, then of its `lang` field, then of the app (D-401).
- `/_live` carries ids of changes and, for signals, values; a client that does not read gets the newest later, not all (D-182, D-330, D-334).
- Signals are kept in memory only, the newest of each key; the greater text wins at the same time; at most 5000 keys an organisation (D-322, D-328, D-329, D-333). Their `alerts` tell once when it begins and once when it is over: who writes the row in `sd_core.signal_alerts` first tells; no job, no lease; past twelve notices an hour, counted for all servers in `signal_notices`, they are gathered (D-340, D-343, D-357). A limit may be a number field of the record (D-344); only who sees all alerting values of a record silences them (D-345); one without `of` is silenced key by key, on the page; `GET /_silences` tells of both (D-357, D-364).
- Bounds are part of a design: checks of typed values take linear time (D-233), ranges, groups and measures have a most (D-300, D-313). A lost connection is 503, a full disk 507 (D-326). Answers on their way are counted in bytes for a person and an organisation, who takes nothing is cut off, eight requests of a person are in work at once; the time of a statement belongs to the request, not to the connection, and jobs have none (D-342). A PGlite folder is one process's; `<folder>.lock` says whose (D-343).
- Workflows: transitions are the only way to change the state; approvals count for one version of the record and one person once, `not_by` looks at the history; a stand-in acts with the rights of who is away (D-072, D-073, D-253 to D-255, D-318, D-327).

## Screens

- Emails go out in any language, with its dates and option names; platform words and PDFs are English where it is not Turkish; screens are en and tr (D-405).
- View models without a framework; React draws them, the text form prints them; data by a `DataSource` (D-042, D-045). List state is the query string in the address (D-048).
- Budget: 250 KB gzip at the start, 20 KB a later screen, 90 KB the studio; what is seldom needed is a `lazyPage` part, fetched `ahead()` where a click must not wait (D-247, D-291, D-323, D-335, D-400).
- The look: tokens from `theme`, 36 px controls and 44 on touch, colours by meaning only with a word beside them; green and red for a change only with `better` (D-146, D-203, D-224, D-226). Icons are a fixed list copied from Lucide (D-203).
- Phones get their layout without spec keys (D-204). Motion only on entering, none when asked not to (D-155).
- Open forms are never redrawn under somebody's hands (D-182). No timer takes "Undo" away (D-228).
- Offline: reading is opt-in, only new records are written (D-206, D-256). API answers are never in the service worker's set (D-205).
- App components are two files, a required text form and a view; types and shims only from `@specdesk/ui`; one that edits says `edits`; addresses come from `ctx.href`, which gives none where the reader may not go (D-151 to D-153, D-324, D-332, D-339).
- The columns of a day in a calendar are its `group_by`: all options, of a link the records of that week; moving stays with month and week (D-397).
- One table model for a report on screen, in text, CSV, Excel, mail; totals are queries, not sums of cells (D-295, D-297). Marks have one meaning everywhere; against peers they compare with the median, from five values on (D-298, D-299, D-338). Labels are laid out once in millimetres for page, PDF and ZPL; ZPL was never tried on a printer (D-319, D-341). A draft goes by states or a condition every reader can read (D-336). A card shows the picture that was named or none (D-337). A report draws a funnel or scatter of its records beside its table (D-348); bars on pages take marks too (D-349). A report on paper is laid out from the same model: upright, across, smaller, then in parts (D-356); `footer` and `sign` stand on paper only, and the paper is the app's (D-360). Long texts go through `long-text.ts` before pdfkit measures them (D-358).
- Charts: at most eight parts, the rest together, ranked on the server; a click stands in the address (D-294, D-307 to D-309, D-320, D-321).

## Studio and agents

- The studio writes the same files by the same patcher and check as MCP; only with `--studio`, admin only (D-091, D-092). Every spec key has a field there or a reason in `studio-coverage.test.ts`; names of keys in `studio-names.ts` (D-209, D-238, D-241).
- Its preview is the real API of the unsaved spec, reads only, without the app's code (D-242).
- CLI and MCP give the same short text (D-081, D-082). Another day (`--at`) is a trial that is taken back (D-378). What an admin decides on a screen `specdesk admin` decides as well, `on` only with `--apply`; not over MCP or a key; finding and erasing personal data stays on the screen (D-384). `data` prints words for people first, then the line for programs, when `--user` chose a language (D-385), an import each mistake once; a name finds a user only when one alone has it (D-395). `spec_write` refuses to drop pages or views without `replace` (D-169). Unknown arguments are refused by name (D-220). Limits: guide 4 KB, tool list 5 KB, each `schema` topic its own. `data transition`, `data attach` and `render` work at a server with a key, without its database (D-351), and so do `data insert`, `update`, `import`; silencing takes a person (D-361). A workflow can be drawn in one line, `a > name:b | c, b > d`, and changed by its line (D-353, D-363).
- Evals: a brief, checks by the harness, a replay for every task; models run as subagents through `agent-cli`; paid runs only with the user's consent (D-080, D-088, D-090, D-143).

## New since the last phase

| No | Date | Step | Decision | Reason |
| --- | --- | --- | --- | --- |
| D-409 | 2027-01-01 | 47/01a | A role counts on the records its own row rule covers: transitions, approvals, stand-ins and corrections ask it there. `read` and `write` roles of fields stay without the record | Somebody who writes in one project and approves in another approved in both |
| D-410 | 2027-01-01 | 47/02 | Small releases (0.3.x) come from main, keep the platform schema, and take fixes and additions no app notices; only closing a hole may refuse what ran before, and the notes say so. `latest` and the docs online follow the highest tag | The version before stays the way back, and a fix is out on the day it is made |
