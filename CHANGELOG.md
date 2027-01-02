# Changelog

## Unreleased

- An app adds routes of its own to the API: `routes` in app.yaml names the method, the roles and the fields it takes and gives, a function in
  `hooks/_routes.ts` does the work, at `/api/v1/_app/<name>`. The platform checks what comes in and what goes out and runs it in one
  transaction; `ctx.records` has the rights of who asks, and a `get` cannot write. See [routes of your own](docs/site/routes.md).
- Components ask such a route with `useRoute` and call one with `useCall`, typed by `specdesk types`; what they call they name in `calls`.
  `specdesk route <dir> <name>` runs one over sample data, a database or at a server, and takes back what it wrote unless told `--apply`.
- A route may ask another server: `servers` in app.yaml has its address and, from the environment, its key; the `ask` of the route runs before the
  transaction, so nothing waits for a slow one. A late or wrong answer is `502 AP502`. See [asking another server](docs/site/routes.md#asking-another-server).
- A route of the app is stopped after 30 seconds, or its `timeout` (`504 AP504`); nothing it wrote is kept.
- The records that belong to another (`belongs: true`) are typed in rows on its page and saved with it, also before the first save: Enter and Tab
  make the next row, cells copied from a sheet go in, and a wrong row says where. Nothing changes in the spec; a `related` list of
  such an object becomes rows for people who may change the record. See [parts of a record](docs/site/concepts.md#parts-of-a-record).
- `POST` and `PATCH` of a record take `_parts`: the rows of what belongs to it, all saved or none.
- The filter of a link may go by a value copied from another record: `filter: "project={project}"` where `project` has `fetch: request.project`. The
  pick offers what fits once the request is chosen, and a save with another one is refused.
- `specdesk check` warns when no form shows the parts of a record (`VW025`).
- My work shows what waits for your approval with its amount and buttons: approve, send back or refuse without opening each record. It lists
  steps with `approvals`; give a step that one person approves `approvals: 1`. `GET /_work` has `version` and `others` for it.
- A table without rows starts with one to type in; left empty it is not saved.
- **Fixed:** the parts of a closed record stood newest first and only five of them; now all up to 100, in the order they were typed.
- `format: percent` on a `decimal`: stored as the fraction (`0.05`), read and typed in percent (`5%`), with no change to formulas. Excel files show
  percent, an import takes `5%` and `0.05`, and `specdesk check` warns of limits written as the percent (`SD064`). See
  [rates in percent](docs/site/concepts.md#rates-in-percent).
- **Changed:** the API refuses a query parameter it does not know (`400 AP010`, with the ones there are), where it went on without it: an
  import with `?key=` for `?upsert=` made every row anew, and `?dry_run=1` wrote the records. Yes and no are `true`, `false`, `1` or `0`. Lists
  and figures did so already. See [a device that sends figures](docs/site/integrations.md#a-device-that-sends-figures).
- A page may be drawn by code alone: `type: component` in `views/_app.yaml`, over the whole page or with `window: true` over the whole window
  for a screen on a wall. Libraries of the app's own come with the page and not with the start; `useLook` gives the colors of the app to what
  draws by itself; `specdesk scaffold component <app> <name> --page` writes one. See [a page that is code](docs/site/components.md#a-page-that-is-code).
- `data()` of a component reads other objects too, by names in `also`; `ctx.of(object)` says their values.
- `drawView` of `@specdesk/ui/testing` takes `signals`, the live values a view is tested with.
- **Fixed:** code of an app that names a TypeScript file `./x.js` (as the docs do) was not found by `render`, hooks and jobs.
- `specdesk serve` takes a changed file of `components/` without a restart. After a reconnect open pages look for a new version at once.
- Components of an app read and change records: `useRecords`, `useRecord`, `useActions` and the ready buttons `<Steps>`, with the rights of the person, the
  questions and the words of the form. What a component changes it names in `writes`; `specdesk check` tells what is missing (`CM005`). `drawView`
  of `@specdesk/ui/testing` draws a component over sample records in a test. See [reading and changing records](docs/site/components.md#reading-and-changing-records).
- In every table of a form Enter goes to the next row, and a range copied from a sheet can be pasted.

## 0.3.1 — 2027-01-01

A security fix for apps where a role is limited to some records, and mended imports. Please upgrade when a role of your app has `where` or
`only: own` and somebody has two roles.

- **Security, also in 0.3.0:** a role counts on the records its `where` or `only: own` covers, in transitions, approvals, stand-ins and
  corrections too. Before, an approver of one project could approve in another that they saw as its editor (`PE001` now).
- A row rule may ask the rows of a linked record: `where: tour.tour_guide.guide.user=$user` at a traveller shows the guide of a
  tour its travellers, without a hook. At most two links, then the rows, or a link, the rows and a link.
- **Changed:** a rule over the rows of a table or the parts of a record is refused (`SD048`) when its role may not read a field on the way.
- **Fixed (also wrong in 0.3.0):** people can import their own export again when it has a link they may not open (`—`): the record keeps
  its link, and a new one goes without it, which the import says. A skipped column with such a link stops no import any more, and two
  records of one name, or a person given by email, are no longer told as a difference.
- **Changed:** a rule that asks the records of its own object is refused (`SD047`) where the role may create or update them: a row of
  their own would let people in anywhere.
- `SD047` says how far a path may go, and no longer suggests the very name it refuses.
- **Fixed (also wrong in 0.3.0):** the hint of `SD055` suggested sums that give another figure when the formula multiplies, rounds or has a
  condition (`round(delivered * price, 2)`). Whoever followed it should look at such totals.

### Upgrading from 0.3.0

1. Run `specdesk check` with the new version: a `where` over rows is refused when its role may not read a field on the way (`SD048`).
2. Look who has two roles with different records: a step they ran with the role for other records is closed to them now.
3. Follow [Upgrading](docs/site/deploy.md#upgrading). The platform tables stay at schema 42, so 0.3.0 still runs on the database afterwards.

## 0.3.0 — 2027-01-01

### Since 0.2.0 in short

- **Working together:** comments, assignments, activity, live screens, "My work", proposals of agents
  that a person approves, approvals by several people, stand-ins.
- **Finding and seeing:** search in every list and across the app, saved views, trees, calendars, Gantt
  charts, report emails, Excel files in and out.
- **Everyday records:** trash and restore, undo of an import, records that repeat, corrections of closed
  records, emails with a PDF, reminders.
- **Everywhere:** phones, an installable app, reading and drafting offline, English and Turkish.
- **Studio:** the whole app can be made and changed in the browser.
- **People and safety:** people screen, second step at sign-in, sessions, rights by row and field,
  personal data to find, take out, erase and keep for a time, an organisation as one file.

### Upgrading from 0.2.0

1. Run `specdesk check` with the new version on your app. It finds what is refused now: filter values the
   API would not take (VW004, SD044), fields named `q`, `sort`, `limit` or `offset` (SD032), copies of
   fields that others may not see (SD048), and hooks that ask the machine for the time or another program (HK003).
2. Read the **Breaking** notes of the changelog when you have hooks (values they write are checked), users with
   narrow rights (they link only records they may read) or imports (`1.250` is refused as unclear; a time
   without an offset is read on the app's clock).
3. Make a backup and follow [Upgrading](docs/site/deploy.md#upgrading). The platform tables go from
   schema 7 to 42 with the first `db apply`; there is no way back but the backup.
4. New settings, each optional: `SECRET_KEY` (second step; keep it with your backups),
   `FILES_DIR` with room for files with everything of an organisation, `TMPDIR` with room for a restore.
   With PostgreSQL the `pg_trgm` extension makes search faster.
5. Afterwards an admin decides under **People** who needs a second step and under **Personal data** which
   keeping times start. Neither is on by itself.

Phase 46 (nothing taken for what it is not):

- A release comes as an image (`ghcr.io/muskec06/specdesk`), a tarball for Node 22 and docs on GitHub Pages; there are no npm packages.
- An import says when a column it skips contradicts the record: the line, the cell and what the record has, in the command and in the dialog.
  `data import --leave <column>` leaves out a column no field has, and `--under-way` works with `--server` too.
- **Changed:** `data` commands that write refuse a database behind the spec; run `specdesk db apply` first.
- An export shows `—` for a link its reader may not open; with `--names`, in JSON and for users it stays the id.
- **Changed:** the export of an object whose records can be corrected has a last column "Replaced by"; an import skips it. Lists and related
  records leave out the parts of a replaced record, except under that record itself.
- `_current=true` leaves out replaced records as well, not only their parts, and is refused (`QL004`) where nothing is ever replaced.
- A value a record works out of its own fields and that breaks its `min` or `max` says so with its label and what it would be (`DV028`), not
  with the name of a rule in the database (`DA013` before).
- Dates in emails have the month as a word in German too, as in the other languages.

Phase 45 (what belongs together):

- `belongs: true` on a link: the record is a part of the linked one. It is locked, deleted and restored with it, and keeps its `live` copies while
  that one is locked. Its form says with what it is closed, and the question before a delete counts what goes along.
- `specdesk data imports`, `undo`, `remove` and `restore`: the files read into an object, one of them taken back, a record deleted and brought
  back; all also at a
  running server.
- An import asks about `1.450` in a `decimal` without `scale`, and about `5,000` in whole numbers of which none shows that they are in groups.
- An import reads `E-mail` as `email` and `4.200` as a whole number, and skips an `ID` column, which an export writes when asked
  (`--columns id,name`).
- Emails go out in any language that `lang` says and the texts have, with its dates, numbers and option names; `check` warns of
  languages nobody speaks there (IN003).
- The `where` of a permission may ask the rows of a table: `lines.translator.user=$user` shows a job to everybody with a line in it.
- A link to a record somebody may not read shows a dash instead of the first figures of its id.
- Correcting a record takes its parts along as copies; reports, tiles, boards, calendars, counts and reminders leave out those of the
  record that was replaced.
- `refetch: true` beside `fetch`: the copied value is taken again when the link leads to another record, and only then.
- **Changed:** a record that others have a required link to is no longer deleted (`409 DA025`, with how many and which). Hooks still can.
- Changing a record one may read but not write says so (`PE004`) and no longer "not found".

Phase 44 (work under way):

- On a command line: `data transition` takes a step by its label and lists the steps there are; no more "Reload the page"; a dry run says so first; an import
  says where a value it left out is set; a view for other roles is refused as that.
- `db plan` and `db apply` say how many records have a value in a column or table that goes.

- Records under way come in as they are: an admin imports a file with the state and the fields that steps fill in (`data import --under-way`, a box in the
  import dialog). No step runs; what every step into a state requires has to be there. `--from-db` brings such fields too.

- `read` and `write` roles on a column of a table: a foreman writes hours and does not see what they cost. Such a column is missing from records, forms, prints,
  exports, history, reports and proposals, and keeps its values when somebody saves the rows who does not see it. `check` refuses what would show it another way.

- A report email can be seen before its first day: "Send now" in its window and `data saved --show <id>`, for the period it will ask for then.
- The history keeps what it says of a field that was removed from the spec, for administrators; erasing a person reaches it too.

- A column of a table that code fills (`readonly`) stays when somebody saves the rows; it was emptied before. An approved proposal leaves what its rows do
  not mention.
- An import of finished records can be taken back although their state locks them.

- `render /<object>/<id>/email/<name>` shows an administrator the emails of an object with closed fields too. Sample records meet rules that look at a
  state or a count; when none does, `render` says so in a sentence.

Phase 43 (moving in and moving on):

- Hooks and jobs run a step of a workflow: `ctx.records.transition('lease', id, 'start')`, with its conditions, hook, notices and emails.
  `specdesk types` knows the names of the steps (run it again: HK004 says so), and `check` tells a wrong one. Whoever writes the state itself is told the call.
- Hooks that run one another without end are stopped with a message, 50 deep.
- Words where people stumbled: a filter on a link shows how to ask by name (`landlord.name=Ahmet Yılmaz`), and `render` prints hints. A sum of a sum (SD055)
  shows the fields to write, a formula cut at its comma in `{ }` says it needs quotes, and `schema` names the objects of the platform.
- A limit that is passed (DV028) says what there is now and what it would be. A field that is not for somebody says so, in place of "Reload the page".
- `data` takes a day as an import does (`05.01.2027 15:00`), and `--columns record_name`. A dry run names records by their title and links by what they lead to;
  records without a number are called by their title, with the id beside it.
- Reminders of data that came late: `data import`, `db plan` and `jobs run <dir> reminders` say how many are too old to go by themselves, and
  `jobs run <dir> reminders --since <day> --apply` sends them, each once.
- `lang` in `emails` names a field that says the language of somebody who is no member. `admin outbox` also shows automatic emails that wait.
- `specdesk data saved`: saved lists, reports by email and calendar addresses by command, with the rights of `--user`.
- `data` reads `1.250,50` and `10,5` as numbers and asks what `1.250` is; before, it was 1.25 without a word. The preview of an email is in the language it goes
  out in.
- Security review of the phase: two runs of the reminders at once sent a dated email twice; the refusal of a limit told its numbers through a hook to somebody who may
  not read them. Both are mended.

Phase 42 (what the clinic missed):

- Formulas: `ceil(x)`, `floor(x)`, `add_minutes(starts_at, minutes)` and `add_months(given_on, 12)`, where a shorter month ends with its last day.
- Saved lists, report emails and calendar addresses that ask for a field or an option that has gone open without that condition and say
  so; whoever saved a list keeps the rest of it with a click. An order by it is left out. `db plan`, `db apply` and the studio count them
  (`fits` and `gone` in the API).
- Hooks and jobs have a calendar: `ctx.addDays(day, n)`, `ctx.addMonths(day, n)`, `ctx.daysBetween(from, to)`.
- `specdesk data amend <dir> <object> <record>`: a correction, as the button makes it. In `--values` a time without an offset is on the
  clock of the app. A link to a user takes the name when one alone has it, everywhere a link takes a text.
- An import in the language of the person says each mistake once, with the field and code at its end; before, once in words and once for
  programs. Programs read `data` as a user without a language, or the API.
- A dry run says `41 -> 28.5`, not `41.000 -> 28.500`. `render …/email/<name> --lang tr` shows the email in that language.
  `admin emails … on` without a mail server says what it would do.
- `copy: false` on a field, a column or a whole table: a copy of the record starts without it, in the form and with `data copy`, and says so.
  A record that repeats takes it only when it is required; a correction keeps everything.
- A calendar of times shows its week with hours: each entry where it is and as long as it takes, those at the same time side by side, what takes a day or more
  above. Phones list the day with beginning and end; `render --text` says the hours and what stands side by side.
- `group_by: <select or link>` on a calendar adds the day with a column for each person or room, also who has nothing: all options, or the linked records of that
  week. A phone lists them one under the other.
- The history names a changed row of a table by its first link or text: "Drugs, row 2: Amoxicillin · Dose 1 → 2".
- Calendar addresses say people by name. `serve` warns of waiting emails only without a mail server, and says the clock of the jobs. The address of a week or a day
  (`?_mode=day&_at=2027-01-14`) is in the docs.
- Hooks: `ctx.addDays` and `ctx.addMonths` refuse 30 February and years beyond 9999. `data` and imports refuse a time on a day there is not, in place of moving it.

Phase 41 (to be relied on):

- A new name keeps everything: `renamed_from` of an object or a field takes the history, comments, assignments, notices, saved views,
  report emails, proposals, numbers, limits of API keys and rules that are on along, in the transaction of the migration. Before, only
  the records came along. Files are found as before, and old addresses lead to the new name. Platform schema 42.
- A database renamed by an earlier version gets back what stayed behind with the next `db apply`, as long as the spec still says
  `renamed_from`; else `specdesk db names <dir>` says what stands under names nobody has, and `--give hall=venue` gives it back.
- `db plan` says what a change does to an app in use: records a new `min`, `max`, `gt`, `lt` or `max_length` refuses, with their number
  and names (MG017; before, MG010 with the words of the database), records that a new `require_if` asks for a value, and automatic
  emails and keeping times that stop because their text changed. The studio says the last as well.
- `--move dish.allergens:nuts=peanut,milk=dairy` is refused with the `--move` that was meant. Several moves of one field are one line
  in the history of a record, not one each.
- A line of a table reads the record it is in: `portions: { type: int, default: "= order.guests" }`, in `computed` too. What nobody typed
  follows when the record changes.
- `specdesk data copy <dir> <object> <record>`: a new record from another one, as the button does.
- An import names the options there are in the words of the reader, takes `;` and new lines in a cell of several options, and asks for a
  number where there is none. `render --text` says "read-only" and "worked out" in the language asked for.
- The history, activity, `data … --dry-run` and a proposal say what changed in the rows of a table, not `2 rows → 2 rows`: which came,
  which went, and each value before and after. In the API a change of a table has a third part with them. Searching and erasing
  personal data read it too.
- `specdesk data export … --lines <table>` and `_lines=<table>` in the API: the rows of a table field in CSV, Excel and JSON.
- Saved lists, report emails and calendar addresses follow an option that `--move` gives another name; before, they ended in an error.
- An object or field that takes a name another one had before keeps its own history; it went to the one that was renamed.
- The daily look at files goes on when an object that had been renamed is gone from the spec; it stopped there for good.
- Erasing a person also empties lines worked out from what was erased. `check` tells of formulas that show a field to a role that may only
  create (SD048). The history shows no fields of lines that left the spec.
- `data`, `render` and the MCP tools say what an object is called now when somebody uses its old name.

Phase 40 (less code for the usual):

- Expressions know the week: `weekday(d)` (1 is Monday), `month(d)`, `year(d)`, of a day or of a time on the clock of the app.
- A default can be worked out: `due: { type: date, default: "= lent_on + 14" }` follows its fields until somebody types another
  value; the form says which it is. Lines of a table take one as well. A text default that starts with `=` is read as an expression now.
- Rules about other records: `checks: { free: { none: booking, where: "room={room}&starts[lt]={ends}&ends[gt]={starts}", message } }`
  refuses while such a record is there, for a new record, a changed one or the transitions named with `on`. No hook is needed.
- An option of a `multiselect` goes like any other: `db plan` counts the records that have it (MG014; before, `db apply` failed with the
  words of the database), and `db move` and `--move` give them another one.
- The lines of an import and of its undo have a `text` in the API too, in the language of the reader. `specdesk data` prints the words of
  the screen first and the line for programs after them, when the user of `--user` chose a language; an import as well.
- The integrations screen, alerts in the studio and the sign-in of a demo say roles by their labels.
- Fixed: `db apply` failed with MG010 when an object was renamed and a rule of a new field got the name of the rule of an old one
  (`a.b_x` and `a_b.x`).
- The MCP tool `data` takes `dry_run` with `insert`, `update` and `transition` too: done, told and taken back, as `specdesk data --dry-run`.
- From the security review and the acceptance run of this phase: a value worked out (`default: "= …"`) that breaks its limits is not told
  to who may not read the field; rules with `none` hold for two people at the same moment also when two objects exclude each other, let a
  record be corrected, are asked when a record of the same object opens again, and, with `on`, go on once the record is where the step
  led; `admin sign-in --second-step ""` is refused; the history says who set the email about a new device; nothing in a file or value
  that is refused moves the terminal.
- Fixed: the server closed an idle connection after five seconds, so behind a proxy that keeps connections a request now and then met a closed
  one (502). It waits 125 seconds now, longer than nginx and Caddy.
- What only a screen did has a command: `specdesk admin emails` and `admin keeping` turn an automatic email or a keeping time on and off
  (`on` first says what it would do, `--apply` does it), `admin organisation` fills in name, address and logo, `admin sign-in` sets the
  second step and the email about a new device. `--user` names the admin who decides.
- `specdesk admin init --roles a,b` gives the first admin these roles and not all; without it, it says which notices all of them bring.

Phase 39 (told in time):

- `specdesk check` compiles the hooks against the fields of the spec and names what the app does not have, with its line (HK005, a
  warning): fields, objects, options. It needs no tsconfig and no install, and reads hooks without types too. The MCP tool
  `hook_write` does the same for the file it writes. A `check` of an app with hooks takes about a second longer.
- `scaffold hook` writes the types with the first hook of an app.
- `ctx.fail` takes a text for each language (`{ en, tr }`), as `ctx.notify` does: the person gets theirs.
- Every error of the API has a `text` beside its `message`: the same in words for a person, as the screens say it, in the language they
  chose, else of `Accept-Language`, else the first of the app. `code`, `target` and `message` did not change.
- `role_labels: { front_desk: { en: Front desk, tr: Banko } }` in app.yaml says what people read for a role: on the People screen, in
  refusals and approvals. The studio edits it, `i18n export` brings it.
- `db apply --move repair.status:waiting=in_work,parts_due=true --fill repair.shop=Main --user <email>` changes the database and its records
  in one transaction, `db plan` with the same tries it. `db move` takes `--set <field>=<value>`.
- `db plan` tells a new required field that records have no value for (MG016); before, only `db apply` failed, with MG010.
- The label of a step or option that went is no longer replaced by one made of its name.
- `check` tells a text of `ctx.fail` or `ctx.notify` that lacks a language of the app (IN001).
- `data insert`, `update`, `transition` and `attach` add the words of the screen under a refusal when the user of `--user` chose another
  language than English. The first column of a CSV or Excel export with labels is called `Record`/`Kayıt`; an import knows it.
- `specdesk jobs run <dir> reminders --at 2026-10-05T07:00` prints who would hear what on that day, in their language, with the dated emails
  as they read, and keeps and sends nothing; `watches` too. `jobs run <job> --at` tries a job of the app. `jobs list` names them all.
- `specdesk data insert|update|transition --dry-run` prints what would change and who would hear of it; `--at` says what day it is for
  rules and hooks.
- `SMTP_URL=file:<folder>` writes emails as `.eml` files; `specdesk admin outbox --show <id>` prints one.
- `specdesk admin invite <dir> <email> --roles a,b [--lang tr]`: a person with a link to choose a password.
- The email about a new sign-in says the time in the time zone of the app.
- Expressions count in days: `lent_on + 14`, `today() + 60`, `due - lent_on`, in formulas, checks, `if` and `set`, in the browser too.
- Titles of notices take a field of a linked record (`{customer.city}`), with the rights of who reads them.
- `--values` of `specdesk data` takes an option by its label in any language of the app.
- From the security review of this phase: `{customer.city}` in a title of a notice obeys the read roles of `customer` too (SD048), an old
  notice shows nothing of a field that has gone, a trial waits five seconds at most for people at work and does not upgrade the
  platform's tables, and an organisation's studio is not told how many records of others lack a value.
- An invitation made with `admin invite` shows on the People screen. The role `admin` reads `Yönetici` in Turkish.

Phase 38 (sure by itself):

- **Breaking:** `specdesk check` refuses hooks that ask the machine for the time, for chance, for files, settings or another program
  (HK003): use `ctx.now`, `ctx.today` and `ctx.records`, or end the line with `// allow HK003: <reason>`. An app with such a hook does
  not start until one or the other is done. Jobs may ask other programs.
- For who works on specdesk: `pnpm test:changed` runs the tests that the files changed since `origin/main` can touch, over all
  packages, apps and fixtures.
- `specdesk types <dir>` writes `hooks/_types.d.ts` from the spec: with `HookContext<Objects, 'loan'>` a hook with a wrong field, object or
  option does not compile. `check` warns when the file is behind the spec (HK004). Hooks without it stay as they are.
- Migrations tried on random pairs of specs, which found three mistakes, now mended: a changed type that no value can be read as (`date` to
  `int`) failed in PostgreSQL also when destroying was allowed, now the column is made anew; a new object could not have the old name of a
  renamed one; two objects such as `sale` and `sale_record` with a unique `name` could not be in one app.
- For who works on specdesk: a failing pair is printed as the smallest YAML that shows it, with the line that runs it again.
- Titles of notices (`notify` of a transition, `reminders`, `ctx.notify`) take a text for each language, `title: { en: ..., tr: ... }`;
  everybody reads them in the language they have chosen, old ones too, on the screen and by email. `{field}` in them reads as on the
  screen: the label of an option, an amount with its currency, a date, the title of a linked record (it was the id). `i18n export` lists
  them, and `check` warns where one lacks a language (IN001). `GET /_notifications` has `words` next to `title`, which stays in the first
  language of the app and has labels in place of stored options. Platform schema 40.
- `subject` and `text` of `emails` take a text for each language too: a member with the address reads their own, everybody else the
  first of the app. `i18n export` lists them. An email that is turned on and has one text goes on as before.
- The history says a step or a state that is no longer in the app by its last label (`names` in the answers of the timeline and
  the history). Labels are kept from this version on. Platform schema 41.
- The admin chooses the language of a new person; `admin create-user` and `add-member` take `--lang`.
- `specdesk db move <dir> <object>.<field> <old>=<new> --user <email>` gives records with an option or state that goes another one, and
  `=<value>` fills empty ones; the history says who did it. `db plan` tells of records that a new `default` leaves empty, and of
  empty yes/no fields that a filter by `=false` does not find. MG014 names the command.
- `data update` with what is there already says so and makes no version; at the API `PATCH /<object>/<id>?same=keep`.
- `render --text /<object>/<record>` takes a title or unique value, as `data` does.
- Blocks of live values that are of no record say that the filters of the page do not reach them.
- **Changed:** a `notify` of a transition tells only who may open the record, as reminders do; before, people with `where` or `only: own`
  got a line without words in the bell and the title by email.
- **Changed:** a title of a notice cannot name a table or an attachment (WF009), nor an amount whose currency field has `read` roles
  (SD048). Long texts in it are cut at 200 characters.
- Notices no longer say the title of a linked record that the reader cannot open any more, or that is gone; erasing a person takes
  the notices and emails about other records that name them.
- The hook of a transition changes `doc`, as `before_save` does: the reference said it writes the record itself, which always failed with
  DA004. It now says so (`this record is written after the hook`), and `ctx.attachPdf` belongs in `after_save`.
- A command that needs what the database does not have yet says `the database is behind the spec`, not a page of SQL; MG010 for a new
  required field names the way.
- `render --text` with `--user` is in the language of that person, unless `--lang` says another.
- HK003 finds mistakes, not malice: a hook is code of the app.
- One mistake gives one error: a wrong value in an object or view no longer hides the whole of it, with "unknown object" in every file
  that speaks of it.

Phase 37 (to the last mile):

- `i18n export` also lists the names the app makes itself where a label is left out (objects, fields, options, steps, states, views,
  pages, live values, forms), and headings of forms, groups of the menu, subtitles and messages of patterns, which it left out until
  now; `import` writes their labels. `check` counts the names without one for a second language (IN002, a warning).
- `specdesk data insert` and `data update` write one record, `data import` a file, at a database or with `--server <url>` and a key.
- `specdesk data silence` says where a person silences an alert; no key does.
- **Changed:** an import that finds a record as the file says leaves it alone (no new version, no entry in the history) and
  counts it as `unchanged`; one that changes nothing at all is not in the list of imports.
- **Changed:** amounts in CSV have the decimals of their currency (`12.50`, `1250` yen) in place of four; more digits are kept.
- A report can have a text below its table and lines to sign on paper: `footer`, and `sign: [Prepared by, Approved by]`.
- Filters of a page go over links (`on: { call: lift.city }`) and by a text field, which offers the values there are, at most 50.
- Filters go over two links as well as one (`machine.site.city=Bonn`), so a row, bar or cell grouped over two links leads to its
  records and can be chosen on a page.
- `scaffold workflow` changes a workflow that is there: without `--states` it prints its line, a changed line keeps the roles,
  conditions and notices of the steps that stay and lists what goes. The studio shows the same line and takes a changed one.
- `db plan` tells how many records have an option that goes, such as a state taken out of a workflow (MG014); until now
  `db apply` failed on the rule of the database, without a number.
- Of bars of live values one key can be silenced, chosen from the menu, or all. Until now it was always all of them.
- A block about records says which of them are silenced, by whom and until when. `GET /_silences` tells of them too.
- A figure whose `key` has no value names the keys there are, in `render --text`; the page editor offers them as a choice, and
  `check` names those other blocks show where one has none.
- `$week`, `$month`, `$quarter`, `$year` in filters: the first day of the period, `$month-1` that of the month before.
- `paper: Letter` in app.yaml: the paper of prints, reports and the PDFs of emails, where nobody chose another.
- The text form of a report has the subtotals of its groups, as the screen and the PDF have.
- **Changed:** a `list` block with a `view` and no `label` is headed by the name of that view, not of its object.
- Filters in words say `from` of days and `at least` of numbers, no longer both. WF001 names the key a state stands in, and
  `objects` over MCP shows the conditions, fields and notices of each step, and the final states.
- `render --text` names the steps of a workflow and the states they lead to in the language asked for: `Planla [plan] -> Planlandı`.

Phase 36 (the first hour):

- `scaffold workflow --states "draft > send:sent > accept:accepted | decline:declined"`: a workflow with branches from one line;
  `name:state` names the step. The plain list is a chain as before, and the answer says so. The studio takes the same line.
- `specdesk db number <dir> <object>`: numbers for the records from before `naming`, in the order they were made; `db apply` says
  when there are some. The page of a record shows its number beside the title. `data transition` and `data attach` take a title.
- `specdesk data export --server <url>` and `specdesk data send <dir> <signal> <record> <value> --server <url>`: rows out of a
  running server and a live value to it, with an API key.
- The page of a record shows the live values of its object that the reader may read, in the browser and in `render --text`.
- Lists, counts, exports, saved filters, views and page blocks can be filtered by a field of a linked record, over one link:
  `machine.hall=north`, with the reader's rights on both. Bars, cells and rows grouped so lead to their records, and the
  filter bar offers the fields over a link that the view shows.
- **Add filter** takes a yes/no field as it stands; until now Apply did nothing before the choice was changed.
- A report is a PDF too: filters in words, chart, groups with subtotals, marks, the company at the top; across the page or in
  parts when it is wide. From **Export**, `GET /_reports/<object>/<view>?format=pdf`, `render --pdf`, and in reports by email
  (`format: pdf`). Platform schema 38.
- Several servers on a database count the notices of an alert together: people get as many as with one server.
- A signal without `of` can be silenced too: on the page that shows it, key by key, by who is told. The page says beside the
  value who did and until when. `GET /_silences`, `PUT /_silences/<signal>`. Platform schema 39.
- A notice about a live value without a record can be read; until now the inbox showed "a record you can no longer open".
- A word of tens of thousands of letters no longer stalls the server when it is printed or put into a report as PDF.
- `data export --server --out` keeps the file that is there until the new one is whole.
- A demo (`serve --demo`) gives the files of reports; until now their Excel file was refused there.

Phase 35 (in real hands):

- The limit of a live value may be a number field of its record: `alerts: [{ when: '>max_temperature', to: chief }]` and
  `marks: { danger: '>max_temperature' }`. Each machine is judged by its own; one without a limit has none. The notice says
  the limit of each. `decimals: 1` of a decimal signal shows always as many places. The studio has both.
- An alert of a choice or a yes/no signal waits for a value: `alerts: [{ when: stopped, for: 5m, to: chief }]`.
- Who is told of a record's live values can silence that for some hours on the page of the record, which says who did and until
  when; what still lasts after it is told then. `PUT /<object>/<id>/_silence`. Platform schema 36.
- Cards, lists, boards and forms show a small version of a picture: 24 cards with photos of 4 MB load 0.5 MB in place of 100.
  The browser that uploads a picture makes it, or that of the first person who sees it and may change the record;
  `?small=1` gives it by the API. Pictures and other files are sent again only when they changed.
- A step of a funnel and a cell of a heat map open the list of their records. A funnel tells records that are still open from
  those that ended otherwise. Reports by weekday or hour lead to their records too. Lists take `status[was]=sent`,
  `status[never]=won`, `created_at[weekday]=1` and `created_at[hour]=09`.
- A report draws `chart: funnel` and `chart: scatter` too, over its records and the reader's filter. Their numbers are on a
  second sheet of the Excel file, the steps in the email as well; the studio has the settings.
- Bars on a page take `marks`: limits, and `above_peers: 20%` for what stands out from the others, of records and of live
  values. `watch` of a report takes them too: people are told once when a row begins to stand out. Fewer than five values are
  not compared, and the report or chart says so.
- `roles` on a view (a report, a board, a print, a second list): for others it is in no menu, tab or link, and its address and
  files say that there is no such view. It hides no data; `check` names roles that could never see it (VW024). The studio has
  it. PDFs and sending go by it too.
- `specdesk data transition` and `specdesk data attach` do a step of a record and put a file on it, with the rights of
  `--user`. They and `render --text` also work against a running server alone: `--server <url>` with an API key in
  `SPECDESK_TOKEN`, no database. The MCP tool `objects` names the errors of a spec.
- Every night the server looks whether somebody changed the history of records in the database itself. Admins get a notice
  when something new does not fit, and see on the organisation screen when it was looked at last and which records it is.
  `GET /_admin/history`. Platform schema 37.
- From the review of the phase: who sees a record only by a rule on its values (`where: status=published`) cannot ask for the
  states it was in before; nobody silences live values that they do not see; `render --text --user` shows the admin screens to
  admins only; `--tenant` for `specdesk data`, needed when the user is in several organisations.

Phase 34 (rounded off):

- `draft` of a print view takes a condition too: `draft: { states: [open], where: 'total[gt]=300&checked=false' }`. One of
  the two is enough; `check` names who could print the record without seeing why it is a draft (VW022). The studio has it.
- `cards: { picture: machine.photo }` puts the picture of a linked record on a card (over one link), or that of another field
  of the record. Who may not read the linked record sees a card without a picture. The studio has it; `examples/workshop`
  shows the machine on its faults.
- `marks` of a report take `below_peers: 20%` and `above_peers: 20%`: a number that far from the median of its column (or of
  its group) is marked without a fixed limit, and the report says what it was compared with, in Excel, PDF and emails too.
- Components of an app link to records, lists and pages: `ctx.href('machine', id)` gives the address, none where the reader
  may not open it, and `Link` of `@specdesk/ui` goes there without loading the page anew. The tiles of `examples/workshop`
  open their machine; `scaffold component --signal` writes such links.
- `alerts` of a signal tell people by a notice, in the app and by email: `{ when: '>80', for: 1m, back: 5, to: chief }` for a
  value that stays past a limit, `{ silent: 10m, to: chief }` for a source that fell silent; once when it begins and once
  when it is over, also with several servers (SG006). The studio has it. Platform schema 35.
- Labels with `paper` as ZPL for label printers of 203 and 300 dpi, beside the PDF: on the print page, for the chosen
  records of a list, by `specdesk print --format zpl` and in the API (`zpl=203`). Not tried on a printer yet.
- Who asks for much and reads nothing cannot fill the memory: 32 MB of answers wait for a person and 128 MB for an
  organisation, then 429 `AP009`; a connection that takes nothing for a minute is ended; eight requests of a person are
  answered at once, the others wait for their turn. A query of a request may take 30 s on PostgreSQL (`QUERY_TIMEOUT`),
  ten times that for reports, exports, prints and imports; then 504 `AP504`.
- A local database folder (`--pglite`) is open in one program at a time; a second one is refused with a sentence. Before,
  two at once (a server and `render` beside it) could break the database.
- Security (review of the phase): uploads that break off no longer use up the places of a person; a body that does not come
  is ended; one very large answer no longer refuses the whole organisation; exports of long texts are counted by their size
  and read fewer rows at a time; past twelve notices an hour an alert gathers them; a ZPL file ends at 32 MB.
- `check` warns where `back` of an alert looks like a value and not a distance (SG007), and says that a `list` block cannot
  show a report. `scaffold component --signal` works when a page names the component already.
- Rules of a form compare numbers as the database does: `total=300` also meets an amount kept as `300.0000`.

Phase 33 (live values):

- `signals` in app.yaml name values that come from outside and change often, without a table: type, unit, the object each
  belongs to, who reads and writes them, how often and how long they are fresh. They are checked (SG001–SG005) and
  described (`specdesk schema signals`). `POST /api/v1/_signals` takes up to 1000 values at once and `GET` tells the
  newest with their age; every server of a database has them, no table is written.
  `GET /api/v1/_live?watch=` follows them, by the rights of the moment. On pages
  `kpi`, `chart: bar`, `hbar` and `line` take a `signal` and show what it is now, pale and with its age once it is old. The studio makes both by choice.
- Components of an app show signals with `useSignal(name, key?)` and name them with `signals()` for the text form
  (`scaffold component <dir> <name> --signal <signal>`); `data.signals` is new in what `text` gets. In a demo signals with
  `sample` move by themselves. Example: `examples/workshop`, with a source in a few lines (`send.mjs`).
- Measured (`scripts/load-signals.mjs`): 1,000 values a second for 20 clients take 12% of a processor core and arrive
  within 0.22 s, 0.42 s across two processes; saves are 7% slower. The limits are in docs/site/signals.md.
- Security (review of the phase): a flood of values no longer pushes a key into the future; a stream tells its beginning in
  parts (`more`), so that readers who do not read cost little; at most 50 live streams for a person and 1000 for an
  organisation on a server; a live ticket counts for the rate limit of its key.
- The stream of live updates no longer queues without end for a client that does not read.

Phase 32 (at a glance):

- A lost database connection no longer ends the server: until now one that broke, or a restart of PostgreSQL, took the
  process down. Requests say so (503 `AP503`) and go on by themselves when it is back; a full disk says so too (507
  `AP507`). `/_health` answers `limited` when a disk is full or the file folder cannot be written. Files of saves that
  ended halfway are removed by the hourly job `sd:files`, and files and `admin backup` are whole or not there.
- From the review at the end of the phase: an import no longer shows what a failing hook said (it can name addresses), a
  history that did not fit keeps no hash made from erased values, and setting the schema number back does not make the
  hashes anew. Stop every process of the old release before this upgrade.
- `not_by` with a field also keeps out whoever took their own name out of it, and a stand-in cannot write it away in the
  same call; a hidden field is not named in the refusal.
- A label with a very long text, or a PDF of many long records, no longer holds up the server: long texts are cut at once,
  drawing pauses for other requests, and one PDF holds at most 20,000 table rows (422 `DA022`).
- A history that was changed in the database itself shows it: entries are chained by hashes, the record says so above its
  activity, and `specdesk db verify` names the first entry of each history that does not fit. Erasing personal data is not
  reported. Platform schema 34; the upgrade gives old entries their hashes (about 15 seconds for 500 000).
- A field widget can also edit: `export const edits = ['text']` in `components/<name>.ts` and it gets `onChange`, `error`,
  `readonly`, `id` and `label` on forms (`scaffold component --edits`). The plain field stands there when its code is
  missing or breaks, and a view that throws no longer takes a page down. `examples/inventory` has a plan of the shelves.
- `chart: funnel` on a page counts how many records ever reached each state of the workflow, from their history, with
  the share of the step before. `chart: scatter` has a dot for each record by two numbers, `x` and `y`, leading to it.
- `chart: heat` on a page or a report shows two groups at once, `group` in rows and `stack` in columns, darker where there
  is more: tickets per weekday and hour, costs per category and month. `weekday` and `hour` are new units of a date for
  every chart and report. The API has `_aggregate?...&_across=`. A dark screen now prints in light colours (faz-32/06a).
- `strip: status` on a list says on one line how many records have each status; a click shows only these. The block
  `status: { object: ticket }` does it on a page. The numbers are those of the filtered lists, for every role.
- `cards` on a list opens it as cards: a badge, a large number, a bar for how full it is, some values and the record's
  picture. A button turns it into the table and back; phones show the same cards. `examples/training` has sessions
  with seats.
- The block `attention` on a page says which records need somebody and why: records that match a filter, what a report
  found past its limit and what waits for the approval of the reader, in one list with the worst first.
- Labels: `paper: {width, height}` on a print view prints one label on a label printer, `sheet: {columns, rows, margin,
  gap}` a sheet of them. The chosen records of a list print as one PDF, on labels from the first free place, or a page
  for each (`POST /<object>/_pdf`, at most 500) (faz-32/05).
- Two pairs of eyes: `not_by` on a transition keeps out whoever created the record, is named by a field or ran another
  transition, also through a stand-in or the proposal of an agent.
- `draft` on a print view writes DRAFT (TASLAK) across every page in the states it names, on screen, on paper and in the
  PDF, so in emails too.

Phase 31 (from what is there):

- `specdesk scaffold app|object --from-db <address or variable>` makes objects, links, options, limits and
  rows of records from the tables of a PostgreSQL database, and says what it left out. It only reads.
- `specdesk data import <dir> --from-db <address or variable>` moves the rows of these tables, with their links,
  each object whole or not at all; `--dry-run` counts first, and a second run brings only what is new.
- `edit: true` on a list lets people type in its cells, by keyboard alone if they like. Each cell is saved for itself,
  and what somebody else typed meanwhile is not written over. The studio has a box for it.
- A year, quarter or month chosen in a chart of a page can be opened: the chart shows its months or weeks, the other
  blocks follow, and one button leads back. By keyboard too; it stands in the address (`_in`).
- From the security review of this phase: fields unique together and a missing exchange rate no longer name a field or
  a currency that the role may not read; a query has at most 40 measures (QL006); a comment of several lines in an old
  database gives a valid file, and functions planted there are not run by `--from-db`; erasing a person also takes them
  out of what watches keep.
- `specdesk <command> --help` says how the command is written. `scaffold --from-db` lists a unique key it cannot take
  over for the rows of a table; `data import --from-db` no longer lists a column that the app computes itself.
- `code: qr` or `code: code128` on a text, and on a print or form view for the record itself: a label leads back to its
  record, by the camera of a phone or by a scanner that types into the search. PDFs take the address from `PUBLIC_URL`.
  A print of a record without a number is now headed by its title in place of its id.
- `watch: { to: buyer }` beside the marks of a report's measure tells people when a row passes its limit: once, and again
  only when it had been well in between. `for` waits, `back` sets how clearly it has to be well. What is open stands on **My
  work** and on the report, and can be silenced for a time, which the others see. Platform schema 33.
- `chart: hbar`: lying bars with names in full, the largest first and the rest as Others (`limit`). `beside: category`
  puts the parts of bars side by side. The API ranks groups with `_top=10`.
- `stack: category` on a bar or line chart of a page shows what each bar or area is made of: up to eight parts with a
  legend, the rest as "Others", all numbers in the table below. The API has `_aggregate?...&_stack=`.
- `pattern: '[A-Z]{2}-\d{4}'` with a `pattern_message` on a text says what it has to look like: in forms while it is
  typed, in the API, imports, hooks and public forms. No pattern can take long, whoever wrote it.
- `unique: [[room, starts_at]]` on an object: no two records have the same values in all these fields, also when two
  people save at once. `db plan` counts the records in the way. Both are in the studio.
- `totals: [grand_total]` on a list adds up its numbers over all records of the filter, and under each group: on the
  screen, on pages, in the text form and in Excel files. The API has `_totals=grand_total`.

Phase 30 (living dashboards):

- Filters of a page: `filters: { period: { on: { order: order_date, invoice: issued_on }, default: this_quarter } }` puts a
  period, an option or a record at the top, and all blocks below follow, with the lists they open. The choice stands in
  the address, so a page can be sent with it. A block that cannot follow says so; `check` finds a filter nothing follows
  (VW018). `render --text` takes the choice in the route.
- `marks` on a measure of a report: limits that say critical, warning or good, and a small bar in the cell; also in
  Excel, emails and print.
- The same `marks` on the number columns of a list, on its screen, in list blocks and in its Excel file.
- `running: true` and `before: year` on line charts and tiles of pages and on measures of reports: the year so far, and
  the same days a year before with the change in percent.
- `columns` of a report puts one of its groups across: categories down, months across, with totals on both sides that are
  right for averages too, on the screen, in Excel, CSV and emails. Report emails say now what their amounts are in.
- A click on a bar, a point or a part of a ring narrows the other blocks of the page, a second click takes it back; by
  keyboard and on a phone too. The choice stands in the address. Every chart now has a link to its records.
- The studio makes the filters of a page: it offers those the blocks make possible, with the right field for each object.
- Fixed: text typed in a box of the studio was lost when the file was read again before the box was left. The box now
  stays as it is until then. A key made and moved in the same unsaved draft no longer fails the check.
- A list names the record it is filtered by ("Supplier is Acme") instead of showing its id, and more than two filters get a
  row of their own.
- The app starts with 228 KB instead of 259. Sign-in, forms and pages of blocks are parts of their own: the one an
  address needs comes together with the session, the others as soon as the first screen is there. App components get
  `Select` from `@specdesk/ui` as before.
- Errors about reports and pages lead to the right form when `pivot`, `thresholds`, `rules` or `compare` is written;
  `spec_patch` with `menu.-` begins a menu that is not there yet.
- Security: a period chosen on a page is at most 50 years; reports that compare years refuse days before 1000 and after
  9997 instead of failing; limits of `marks` are not sent to roles that may not read the object.

Phase 29 (values that stay right):

- Rules between fields: `checks: { end_after_start: { must: ends_at >= starts_at, message: … } }` in an object file. The
  form says it while typing, every way into the data asks it (DV029), `db plan` counts the old records that break it.
- Copies that follow: `course_name: { type: text, fetch: session.course.name, live: true }` has the new name in the
  same save, on ten thousand bookings in about a second and a half, with the formulas and sums that read it. Without
  `live` a copy stays as it was ([Fields](docs/site/concepts.md#objects-and-fields)). A changed formula now also
  works out the sums of other objects over it in the migration.
- Names over links: lists have `session.course.name` as a column, also in their Excel file, boards show it on cards,
  calendars in their entries (new: `show`), emails in their texts and addresses. Reports and charts on pages group by
  it or by `session.starts_at:month`, prints show such fields, and a public form offers `show: [course.name, starts_at]`, without copies. Everybody sees only what they may read of
  the linked records ([Views](docs/site/concepts.md#views)).
- Lists in groups: `group_by: session.course` or `-order_date:month` puts headings with the number of records into a
  list, also on a phone and over pages; in the API `_group=…`. A form's layout may name `session.course.name`: shown,
  and new as soon as another session is picked.
- Emails about assignments, mentions, reminders of work, repeats and proposals are in the language of the person, as the
  bell was already.
- Rules between fields are asked when a count or a copy that follows changes, too (DV028).
- Security review of these parts: a report grouped over a long chain of links could bring the database down (two links
  are the limit now); erasing a person empties the copies in the history and emails of other records as well, and an
  erased copy does not come back when its record is opened again; two saves at one moment could leave an old name in a
  copy over two links; two saves that wait for each other are told to try again instead of an error of the server.
- `check` refuses a `fetch` over a link that some readers of the copy may not read (SD048).
- `data` over MCP takes the title of a record for its id; `render` names the address of a view that is asked for as a
  record.
- `check` warns (SD058) when two records can get the same name: a `naming` without a counter or a unique field.
- A write over MCP names the errors of other files in one line, apart from those of the file written.
- The app opens with 5 KB less: what the components of an app may import is loaded only where an app has some.
- Fixed: a list, report or print with a link to an object that the reader's role may not read did not open. It opens
  now, without the name.
- The studio makes and changes rules, with the number of records that break a rule before it is saved.
- Fixed: a text box of the studio showed its old value again after an edit, until the next one. What was saved was
  right.
- Formulas compare a day with a time by the day in the app's time zone, and two times by the moment, also when they
  are written differently (`08:00:00Z` and `08:00:00.000Z`).

Phase 28 (fewer hooks):

- `emails` on an object write to people outside by themselves: on a new record, after a transition or some
  days before or after a date, with the PDF of a print view. An admin reads and turns each on under
  **Automatic emails**; a changed one stops. `EMAILS_PER_HOUR` (100) limits them. Platform schema 31
  ([Email](docs/site/email.md#emails-that-go-by-themselves)). The studio sets them up at the object;
  `render --text <dir> /<object>/@1/email/<name>` shows one as it would go.

- `fetch` and the `where` of a role go over links: `fetch: session.course.price`, `where: trainer.user=$user`, up
  to two links far ([Permissions](docs/site/concepts.md#permissions)).
- Public forms can ask for a linked record: `offer: { session: { where: 'status=open&left[gt]=0', show: [title, left] } }`
  says which records everybody may choose from and what of them is seen; checked again when the form is sent.
- `count: booking` and `sum: booking.price` on a field, with `where`: of the records that link to this one, always
  right; `min: 0` on a formula of it refuses the one too many ([Fields](docs/site/concepts.md#objects-and-fields)).
- Screens say what went wrong in plain words, in English and Turkish, with the labels of the app: the calendar, Gantt,
  board, files, bulk changes, imports, sign-in, blocked buttons and the notifications of the platform showed codes or
  names of fields. The API and `render --text` keep `CODE message`; what a hook says stays as it is written.
- Security review of the phase: emails that a public form makes go have half of the hourly limit, one address each and
  five a day to an address; people in one message count one by one; admins hear of emails that waited too long. A failed
  automatic email names no address. The activity shows an address of a linked record only to who may read all of
  those. A refused limit names the linked record only to who may read it. `check` warns when a public choice shows an
  unmarked copy of personal data.
- `spec_write` says which labels a whole new file dropped.

Phase 27 (ready for 0.3):

- The newest activity of an object, the search for personal data and the list of keeping times are quicker
  with many records (100 000 records: 246 → 6 ms, 1.1 → 0.3 s, 196 → 145 ms). Platform schema 30.
- The app starts with 7 KB less to load (gzip): texts of screens opened later come with them.
- The API description has every route: imports, files, reports, PDF by view, health and the formats of a
  list export were missing.
- A database of a newer release: every command says so in one line (`PL010`).
- Studio: the first click after typing counts (it was lost), and Tab goes on to the next box after an edit.
  The list of link targets tells your own objects from the people who sign in.
- A closed dialog gives the focus back to where you were. Every screen is checked for screen readers and
  contrast, and the daily path with the keyboard only, each night (`scripts/ui-access.mjs`).
- Every route is tested with somebody without a sign-in, an admin of another organisation and a member
  without rights: they see and change nothing.
- Forms say what is wrong in plain words and in the reader's language ("Please fill this in.") instead of
  `DV001 'subject' is required`; a line in the box above a form names the field and the row.
- The arrow keys go into a list from anywhere on its page, and the home page is not in the menu twice.
- `fetch` over two links and a linked field in a row rule: the message says how to do it instead.
- `specdesk scaffold object` without more prints how it is written.
- Docs: [Data protection](docs/site/privacy.md), the REST API by example; the tutorials corrected after
  following them word by word.

- Restoring a backup reads it in parts: 400 000 rows take about 200 MB of memory instead of 825 MB. The
  temporary folder needs room for the unpacked rows.

Phase 15 (collaboration), after 0.2.0.

- Comments on records with `@email` mentions (`/api/v1/<object>/<id>/_comments`); an object
  turns them off with `comments: false`. Platform schema 8.
- Assignments with due dates (`/api/v1/<object>/<id>/_assignments`), a daily reminder of
  overdue ones and the list filter `_assigned=me`; the form shows assignees and every list has
  "Assigned to me". Platform schema 9.
- An activity timeline per record and per object (`/api/v1/<object>/<id>/_timeline`,
  `/api/v1/<object>/_timeline`): changes, transitions, comments and assignments; the form's
  Activity panel replaces History, and the `activity` page block shows recent activity.
- Live updates: `/api/v1/_live` streams changes (Server-Sent Events) to users who may read
  them, across replicas through PostgreSQL LISTEN/NOTIFY. The web app refreshes lists,
  boards and timelines from it; an open form with unsaved edits shows who changed the record.
- Agents only read a real database through MCP `data` (D-176); their changes become
  proposals a person approves or rejects (`/api/v1/_proposals`), and API keys can be agent
  keys (`create-key --agent`). Platform schema 10. The app has an "Agent proposals" screen
  (keyboard: J/K, A, R) and shows proposals on a record's activity; `specdesk mcp --agent`
  treats a PGlite database as real data.

Phase 16 (search and views):

- Search matches all search fields of a record as one text, 3x less work in the database than
  a comparison per field; at 100k suppliers with five search fields its p95 is about 110 ms.
- `specdesk data seed` can run again and on objects with unique fields: it reuses the records
  there for links and numbers its own after them.
- Live updates for bearer tokens: `POST /api/v1/_live/ticket` gives a 60-second ticket for
  `GET /api/v1/_live?ticket=`; the web app uses it when signed in with a token.
- A new proposal notifies the people who may decide it (in the app, and by email with the
  outbox); the proposals page approves or rejects several selected proposals at once, each
  checked on its own.
- `q=<words>` on lists, exports and aggregates: every word in one of the object's search
  fields (`search: [fields]`, default record name, title and text fields), best title
  matches first unless sorted.
- `/api/v1/_search?q=<words>` searches every object the caller may read (row rules and key
  limits apply): a few hits per object, best title matches first; `render --text
  /_search?q=` and MCP `data` list with `object: *`.
- The command palette (Ctrl/Cmd+K) finds records under the commands, grouped by object with
  "All N" to the object's list, and shows recently opened records when its box is empty.
- Saved filters become list views: columns (order, width) and density, and each user may pick
  one (their own or a shared one) as the default of an object's list
  (`POST /api/v1/_views/filters/<id>/default`, `DELETE /api/v1/_views/default?object=`).
  Columns a spec change removed are left out with a notice. Platform schema 11.
- The list page has a column chooser (show, hide, reorder by drag or Alt+↑/↓, density),
  resizable column headers, and "Save as view", "Update", "Make default", "Clear default"
  and "Reset" beside the saved filters.
- A search box above every list (`/` focuses it, Esc clears it); link pickers search with
  `q=` too.

Phase 19 (studio):

- Reading offline also helps on a network that hangs: a kept answer shows after about 6 seconds, while
  a server that is only slow is waited for. What is not on the device says so in plain words.
- Measures without a label read as words: "Sum of Total", "Average Total" (before: "sum Total").
- Long names in child tables use the whole cell; the open and clear buttons come with the mouse or
  the focus.
- The example apps have an icon, also on iPhones.
- Studio: a screen for the app settings (name, roles, languages, currency, company, reading offline);
  icon, record number, searched fields and comments of an object; label and color of every option;
  sample values and more field settings; label and icon of pages, label of views.
- Studio: a new object needs only a name, links can point at new objects and at users, and field
  settings stay open while they are edited.
- Studio: columns of child tables; what a transition needs (`if`, `require`) and writes (`set`); form
  rules and related lists, offered from the links there are. A new workflow makes its field read-only.
- Studio: every object can have views, also one without a views file, and every view type can be added
  and edited: board (colors, limits), calendar, list with record and print included. The menu offers
  named views and hides objects; gallery pictures get a text and a link.
- Studio: filters, form rules, row rules and transition conditions are set as field, comparison and
  value, with options, dates like today − 7 days and other fields to pick; the text stays available.
- Studio: quick edits share one preview, so Save no longer waits for the previews of earlier edits.
- Input boxes with a set width keep it instead of filling the line.
- Studio: objects and pages can be deleted with their views and menu entries, unless something still
  needs them; the first page or menu can be made in an app without one.
- A new object uses its first text field as its title (before: records showed their id), and the title
  follows when that field is renamed or removed. The studio starts it without a views file.
- Docs: "Your first app in the studio"; the nightly builds that app with a browser.
- `render /<object>/<record number>` opens that record. Clearer hints for a form's `layout`, a `sort`
  written into a filter and a view patched in the object file.

Phase 18 (mobile):

- Reports measure a share: `share where in_time=true of resolved_at[null]=false` is the percent of
  the rows `of` names (without `of`: all rows) that match.
- Computed fields can count the time between two dates: `hours_between(created_at, resolved_at)`.
- The studio shows a measure with conditions as text instead of a wrong choice.
- Hooks and jobs: a `ctx.records` call without `await` belongs to the write; if it fails, the write
  fails. Child rows a hook changes or adds are validated.
- DV013 names the record and the values: `contact Ann does not match customer=Acme`.
- A form lists only the transitions of the user's roles.
- Search uses a trigram index where PostgreSQL offers `pg_trgm` (100,000 records: about 100 ms → 10 to
  50 ms). `db apply` and `serve --migrate` make it, also in databases that have no other change;
  without the extension search works as before.
- MCP: new roles in `app.yaml` also reach the sample `note` object while nobody changed it.

Phase 17 (third reference app):

- A proposal whose values cannot fit the spec (unknown field, wrong type, missing required
  field) is refused when it is made, naming the fields; proposals made through MCP now also
  notify the people who may decide.
- My work (`/_work`, `GET /api/v1/_work`): your open assignments across objects, overdue first, and
  the proposals you may decide, with a live count in the menu.
- Filters know the user and the time: `$user`, `$now` and `$today` with offsets (`$now-4h`,
  `$today+7d`) in views, blocks, saved filters and the API. A link field's filter takes `{field}`
  of the same record (`customer={customer}`), in the picker and on save, also when that field
  changes; form `related` lists take `match: <link field>` for records that share a link.
- Permissions by row value: `requester: { ops: [read], where: status=published }`, also with
  `$user`, `$now` and `$today`, enforced on every read path (lists, search, reports, exports,
  history, timeline, live, files, proposals). A record a user writes must meet the rule that let
  them write it (PE004). The studio edits the rule.
- Permissions by field: `read: [roles]` and `write: [roles]` on a field, enforced on every path
  that shows, filters, groups, exports or writes it; `GET /api/v1/_spec` answers the app without
  the fields, views and page blocks the caller cannot read. `check` refuses copies of such a
  field that others would see (SD048).
- A workflow transition takes field values with it (`values` in the API and MCP `data`), saved in
  the same transaction, so a field the transition requires needs no update first.
- Boards mark cards by a select field (`color_by`); `hidden: [<object>]` in `views/_app.yaml` keeps
  an object out of the menu.
- Hook calls say what is wrong: an unknown key in `ctx.records.list` or an update without a version
  used to read any records or answer "not found". `specdesk schema hooks` lists what a hook can
  call; MCP `data` lists users; `scaffold hook` never names a hook twice.
- Fewer calls for agents: clearer errors for view files without `views`, `object` beside `extend`
  and wrongly shaped transitions; a note when a new object has no permissions; `scaffold` takes
  `book>book!`; the guide shows view and menu files.
- A link to a user takes the user's email in the API, MCP `data` and CSV imports.
- **Breaking:** values a `before_save` or transition hook writes into the record are checked like user
  input: type, options, required, links and their filters (DV codes). Until now a wrong option was
  stored and a wrong type was a database error.
- The CSS of app components no longer overrides the UI's responsive classes (the phone menu button
  showed on desktops).
- **Breaking:** a user can link only records they may read (DV010, DV019 for keys); links stored
  before stay valid. Until now a link, and the values fetched through it, could reach further.
- **Breaking:** `specdesk check` validates filter values (VW004, SD044), not only field names:
  a value the API would refuse, such as `status=nope` or an empty `field=`, is now an error.
  Write `field[null]=true` for empty values.
- **Breaking:** fields named `q`, `sort`, `limit` or `offset` are refused by `specdesk check`
  (SD032), as lists read those parameters themselves. Rename them with `renamed_from`.

- The default screens have a visual pass: icons in the menu and on buttons, one main action per
  screen, forms on cards with assignees, comments and activity beside them on wide screens, and
  numbers without padding zeros.
- `icon:` on objects and pages, `tone:` on select options (common words and workflow states get a
  color by themselves), `logo_dark` in the theme, `sample:` values on text and number fields.
- The demo has 12 records per object, spread over eight weeks and over the workflow states.
- A report's chart shows the measure the report is sorted by, and its sections follow the sort.
- The studio, proposals and integrations screens load when opened; the first download is smaller.
- Phone layout: lists, child tables and related lists are cards below 640 px, form actions stay
  at the bottom of the screen, boards snap and have a Move menu, the month calendar lists the
  picked day, and touch targets are at least 44 px. Nothing to set in the spec.
- The app can be installed (web manifest and service worker from the spec), opens without waiting
  for a slow network, shows an offline page and says when a new version is ready. New optional
  key `theme.icon`. Missing files under `/assets/` are now 404 instead of the app's page.
- Reading offline, opt-in with `offline: true` in `app.yaml`: lists and records a user opened stay
  readable without a network for some days; nothing can be saved, and a sign-out clears them. A
  sign-out without a network ends the session once the server answers.

Phase 20 (people and daily use):

- A select sorts by the order of its options, not by their text, in lists, boards, reports, exports
  and `data`: with `[low, normal, high]`, `sort=-priority` starts with high. Values that are no
  longer an option come last. A field that only held a rank can go (the helpdesk example lost its own).
- A `list` block takes `sort`; the studio picks the sort of list and record blocks from the fields.
- Admins manage people over the API (`/api/v1/_admin/people`): add with roles, change roles,
  deactivate (sessions and API keys end at once), with a history; the last admin stays. A person
  chooses their password through a one-time link, emailed when `SMTP_URL` and `PUBLIC_URL` are
  set, else shown once to the admin; `/_auth/forgot` emails one on request. Live streams end
  when their sign-in does. Platform schema 12.
- Screen **People** for admins (`/admin/people`): add a colleague, change roles, deactivate, copy
  a password link, see the history. The link opens a page to choose the password; the sign-in page
  has "Forgot password?" when links are emailed. Old records keep the names of deactivated people.
- Counts of one read as one: "1 card", "1 row".
- `roles` on a menu group or a page: only those roles see it, and links to it disappear for the
  others. `check` warns about a page nobody finds (VW017).
- Studio: "View as" shows the preview of views, forms and pages as one role sees it, and a new
  object asks who may change it and who may read it.
- MCP `data` takes `as: <role>` on a database without real data.
- Field type `multiselect`: several of its options, as badges and checkboxes, filtered with
  `[has]=a,b` (any of them). A text field with commas can become one; the migration splits it.
- Studio: new fields are lines with name, type, options and required side by side, several at once
  and already while making the object; names are typed as people read them. A workflow starts with
  a transition from each option to the next. Views, blocks, menu groups and conditions are added
  by picking them. The loan app of the tutorial takes 82 actions instead of 128.
- Studio: options, defaults, field roles, searched fields, copied fields, notifications, block
  fields and measures (with conditions and shares) are picked instead of typed. An option's
  value can change until it is saved; after that its label can.
- MCP tools refuse an argument they do not know, and `data` refuses `dry_run` on anything but an
  import; both were ignored in silence, so a trial insert wrote. `spec_patch` starts a views file
  that is not there yet.
- The web app is 11 KB smaller (gzip) without TanStack Table, which only kept the selected rows.
- Fixed: on PostgreSQL a `multiple` attachment field could not be written (PGlite could).

Phase 21 (everyday records):

- Copy a record: a button on the form and on a selected list row, the key C, and the command
  palette open a new, unsaved form with its values and table rows. Record number, workflow state,
  readonly, unique and file fields stay behind, and the form says which filled ones did. As text:
  `render --text <dir> "/<object>/new?_copy=<id|@n>"`; `?<field>=<value>` works there now too.

- New look of the frame: a sidebar in a deep shade of the accent (`theme.sidebar: light` for a
  light one) with the app's icon, the company and the account; a top bar with search and
  notifications; a sign-in page with the brand beside it; soft card shadows, tighter titles and
  slimmer controls. Nothing to change in a spec.

- Records, lists and boards read at a glance: a longer record has its key values under the title,
  a record whose workflow is over opens to read (**Edit** opens the fields), lists stress the name
  and the amount and mark one sort column, board cards give each kind of value its place and
  columns add up the money. App components can ask `ctx.tone(field, value)`.

- Dashboards: a kpi with a period shows its last eight periods as small bars; `better: up|down` on
  kpi and compare colors the change (**compare is gray without it**; before, every rise was green).
  Donuts name each part in full and show the total, lines and bars use the whole card, numbers
  share a row they would not fill, and the title band is quiet in dark mode.

- Deleted records can be restored over the API (`/<object>/_deleted`, `/<object>/<id>/_restore`)
  by who may delete them; clashes are named (DV023, DV024). **Deleting a record no longer deletes
  its files**: set `keep_deleted: <days>` in app.yaml to remove both for good after a while. New
  hook event `after_restore`, webhook event `<object>.restore`. Platform schema 13. Records
  deleted before this release come back without their files.
- "Undo" after deleting a record or a selection, and a "Deleted" screen per object
  (`/<object>/_deleted`) for who may delete; `keep_deleted` is in the studio's app settings.
- App components can no longer import the text renderers (`renderForm`, `renderList`, ...) from
  `@specdesk/ui`; they were never documented and now stay out of the browser (D-228).
- Reports by email: "Email me" on a report, daily, weekly or monthly, with its filter and with the
  rights of the reader when it is sent; needs `SMTP_URL`. `/api/v1/_report_mails`. Platform schema 14.
- Security review of everything since 0.2.0. **API keys can no longer make or revoke keys, change
  integrations or write through the studio** (403 AU014; before, a key limited to some objects
  could make itself one without limits). Object limits of a key also hold for comments,
  assignments, deciding proposals and live updates. An overdue reminder no longer goes to someone
  who may not read the record any more. Signing in takes as long for an unknown email.
- From a second reviewer in the same review: a proposal approved by two people at once is applied
  once; a link needs the right to read its target, also when its id stands in another field of the
  record; **a key with object limits links only to objects it may read** (add them with `--read`);
  others' comments are deleted only by who may delete that very record; notifications leave out the
  title of a record the reader can no longer open; a new key after a revoke keeps the limits; the
  API description and error messages name no field hidden from the caller; no redirect to another
  site after single sign-on; what is kept offline goes as soon as somebody else signs in.
  **`specdesk admin add-member` asks for `--shared`** when the account belongs to another tenant.
- Forms for people without an account: `forms` in app.yaml names the object, a create-only role and
  the fields asked; `GET|POST /api/v1/_forms/<name>` take a record, also with files. Limits per
  address and form, a hidden field against spam programs, and answers that tell nothing about
  records (docs/site/forms.md). The page is `/f/<name>`, also in `render --text`, and staff find it in
  the command palette. The helpdesk example has one. The studio makes and
  edits forms, and `labels` gives a field another name on one form.
- Many users at once: lists of the newest records use an index (made for every object at the next
  `db apply` or `serve --migrate`; on a large table writes wait while it is built), and open screens
  no longer all load again after every save. `scripts/load.mjs` measures it; docs/site/deploy.md has
  the numbers.
- `ctx.records.update` in hooks works without `version`: it writes over the newest state, so two
  saves that touch the same other record no longer refuse one another. Too large requests now answer 413
  `AP006` everywhere (before, 400 `AP001` for JSON).
- Fixed: a very long text in an email or number field could hold the server for seconds to a minute.
  Two dots in a row in an email's domain are now refused, as are NUL characters (before, a 500).
- Studio: objects and fields that are saved but not applied yet can be picked for views, pages,
  menus, copied fields and forms, so a whole app can be made before the first Apply. Links, page
  actions and pictures are rows with a page picker, file types are ticked and sample values take
  a line each.
- **A text without a language is in the app's first language** (`languages: [tr]`), no longer
  always in English: an app in one language has plain labels and no missing translations.
- Agents: the hint for a form whose role may do more than create (FM004) names the lines to write;
  the guide lists the route of public forms.

Phase 22 (time and structure):

- **`timezone: Europe/Istanbul` in app.yaml**: `today`, `$today`, periods of reports, dates in record
  names, reminders, report emails and the `cron` of jobs follow that clock, summer time included;
  CSV exports show its hours with the offset. Without it nothing changes; the API and the
  database stay UTC. Hooks and jobs have `ctx.today`, the date in the app. Inputs, filters,
  calendars and public forms use it too, wherever the browser is; the city stands beside an input.
- **The studio in words**: settings, block kinds, field types, functions and choices have names in
  English and Turkish instead of the keys of the YAML (the key shows on hover); fields, objects and
  views show their labels in pickers. Block settings are grouped: what it shows, more settings and
  the look, folded with a line of what is set. Screens are cards like the rest of the app, the
  Save bar stays in sight, and nothing runs over its card at 1280 px.
- **The studio shows the real screen**: the preview of a page, view or public form is drawn by the
  app's own pages from the unsaved edits and sample records, also as one role; its text is one
  click away. It saves nothing and leads nowhere outside.
- Fixed: filters on a time typed in a list or the studio were read in the browser's zone while the
  list showed UTC; a date assignment could look overdue by the browser's day.
- View type `gantt`: records from a `start` to an `end` on one time line by day, week or month, in groups
  and colors. Bars and their ends move with the mouse and the keyboard as a normal save; a phone lists
  the records by their start.
- View type `tree` for an object with a link to itself (`parent`): records under each other, a level
  loads when it is opened, with a text form and an editor in the studio. A record under itself or
  under one of its own is refused with `DV025`, also when two people write at once.
  `GET /api/v1/<object>/_tree/<field>?under=<id>` gives one level.

Phase 23 (money and routine):

- **Amounts in more than one currency**: `currencies` and `rates` in app.yaml, and `currency:
  { field, date }` on an object. Each amount shows the currency of its record; reports, tiles and
  charts convert to the app's currency at the rate of the record's day and say so. Rates are records
  people type or import; a missing one is an error with the record's name (`DA016`), never a guess.
  Apps without `currencies` are unchanged. The studio sets it up (app settings, object settings), forms
  show the currency an amount is typed in, history keeps the one it had, boards add up mixed columns
  in the app's currency, and sample data has rates. Example: `examples/quotes`.
- **Records that come back**: `repeat: true` on an object, and "Repeat" on its records: every so many
  days, weeks, months or years, until a day, with fields left empty. A nightly job makes the copy with
  the rights of the person who set it, once per day also after a restart, makes up for days the server
  was down, and tells the person when a copy was refused. `/<object>/_repeats` lists them;
  `/api/v1/<object>/<id>/_repeat`. Platform schema 15.
- **Correcting a closed record**: `amend: { from, roles }` under a workflow, and "Correct" on its
  records: a copy that starts over takes the place of PO-2027-00012 as PO-2027-00012-1. The old one
  stays readable, can no longer be changed, and leaves reports, tiles and boards; the two link to
  each other (`amends`, `replaced_by`). `POST /api/v1/<object>/<id>/_amend`, the MCP tool `data` and
  proposals (`operation: amend`), webhook event `<object>.amend`, a setting in the studio. Example:
  purchase orders. Platform schema 16.
- Studio and MCP: a field in its short form (`qty: int`) shows its type and takes settings.
- **Changed: a day in a filter on a date-time is the whole day** in the app's time zone, typed or
  `$today`: `seen=2026-12-24` finds everything of that day, `[lte]` counts until its end and `[gt]`
  begins after it. Until now it meant the midnight it starts with. Filters in lists, rules and
  conditions of the form agree; "is" on a date-time asks for a day.
- **Changed: `@specdesk/ui` no longer gives component views the functions of calendars, boards,
  reports, prints, people and integrations** (the types stay). The app starts with 24 KB less;
  boards, calendars, reports, trees, prints and the import load when they are first opened, and the
  studio brings its own texts.
- Time line: the line follows a bar that is moved past its edge, and on a tablet a bar or one of its
  ends moves after a long press.
- Tree: records that stood under themselves before the view was added are shown at the top, marked,
  so that they can be repaired.

Phase 24 (deadlines and approvals):

- **Reminders**: `reminders` on an object tell people so many days before or after one of its dates
  (`before: 30`, `where: status=active`), once per record and again when the date moves. Sent every
  morning, made up for a week after the server was down, only to people who may read the record, and
  with a section in the studio. Example: orders that did not arrive. Platform schema 17.
- **Locked states**: `locked: [approved, sent]` under a workflow lets nobody change or delete a record
  in those states (`409 DA019`); transitions, corrections, comments and code of the app go on. The form
  says so, and the studio sets it. Example: purchase orders from their approval on.
- **Approval by several people**: `approvals: 2` on a transition, `each` for somebody of every role, or
  `{ need: 2, if: grand_total > 50000 }`. The transition runs with the last approval; until then the form
  and the timeline show who gave theirs. A person counts once, and a change to the record takes the
  approvals back. `_transitions` answers `approvals`, webhook event `<object>.approval`. Example: large
  purchase orders. Platform schema 18.
- **Stand-ins**: whoever is away names a person in My work who approves and moves records on for them on
  those days, with their roles and recorded as "for Ada" (`/_stand_in`, `for` of `_transition`,
  `behalf_of` in the history). My work lists what waits for one's approval. Platform schema 19.
- **Drafts without a network**: in apps with `offline`, a new record is kept on the device and sent when the
  server answers; what it refuses waits with the reason. `Idempotency-Key` on `POST /<object>` makes one record
  however often it is sent (`409 DA020` when the key stands for another).
- **Calendars in other programs**: "Subscribe" on a calendar view makes an address that Google Calendar,
  Outlook or Apple Calendar can follow (`/_calendars`, `/_calendar.ics`): what its person may read at that
  moment, read only, taken back in one step. Platform schema 20.

Phase 25 (moving in):

- **Files from other programs**: the CSV import reads semicolons and tabs, `1.234,56` and `24.12.2026`;
  people choose the field of a column and the option of a text in the window, and the choices are
  remembered. `_import` also takes `{ csv, columns, values }`. An amount like `1.250` is now refused as
  unclear; it was read as 1.25.
- **Excel files**: lists export as .xlsx with typed cells, and imports read them; formulas, macros, links to
  other files and files that unpack too large are refused. A time without an offset is now read on the
  app's clock.
- **Reports as Excel files**, from the screen (`/_reports/<object>/<view>?format=xlsx`) and, if its person
  wants, with the report email. Platform schema 22.
- **Imports can be taken back** as a whole while nobody changed their records since; the window lists the
  earlier ones and the activity of a record names the file (`/<object>/_imports`). Platform schema 21.

- **An app from a sheet**: `specdesk scaffold app|object <dir> --from <file.csv|.xlsx>` proposes fields,
  options and links from the columns (also MCP `scaffold` with `from`); the studio does the same under
  "From a sheet" and brings the rows in (`/_studio/propose`, `/_studio/objects`); `data import --sheet` picks a
  sheet; imports read `24 December 2026`, `24 Ara 2026` and days with slashes when the column leaves
  no doubt.
- **The organisation's own details**: an admin fills in name, address, tax number, contact and logo
  (`/admin/organisation`, `/_organisation`); prints, PDFs, emails and the menu carry them, instead of
  `company` in app.yaml. A print footer can name them: `{company.tax_no}`. Platform schema 23.
- **Sending a record outside**: a print view with `send: { to: supplier.email, subject, text }` gets a "Send"
  button that emails the PDF; the person reads and changes the message first, answers go to them, the
  activity says who sent what to whom. `send: <print view>` on a transition opens the window after it.
  50 messages per person in 24 hours (`/<object>/<id>/_send`). Agents can propose a message (`operation: send`),
  a person sends it. Platform schema 24.
- **A second step at sign-in**: time codes of an authenticator app and recovery codes
  (`/_auth/second-step`), required by role or for everybody (`/_admin/second-step`), reset by an admin or
  with `specdesk admin reset-second-step`; needs `SECRET_KEY`. Platform schema 25. People turn it on
  on their own account page (`/_account`); the sign-in page starts in the browser's language.
- **My account** shows where a person is signed in and ends a session or all others, changes the
  password and lists sign-ins and refused tries (`/_auth/account`, `/_auth/sessions`); an email tells
  about a sign-in from a browser not seen before (`/_admin/sign-in` turns it off). Platform schema 26.

- **Personal data**: `personal: true` marks a field; an admin finds everything that names somebody
  (records, deleted ones, history, comments, sent emails, accounts) and saves the picked records as one
  file (`/admin/personal`, `/_admin/personal/find`, `/_admin/personal/take-out`), or erases the person
  from them for good (`/_admin/personal/erase`); `check` warns about unmarked copies (SD052).
- **Keeping times**: `keep: { after: closed_at, for: 2 years, then: erase|delete, where: … }` in an
  object file. An admin sees what would go and turns it on (`/admin/personal`, `/_admin/keeping`,
  `specdesk admin keeping <app>`); then the server does it every night. Platform schema 28.
- **Taking an organisation out**: `specdesk admin take-out <app> --out <file.zip>` writes the app, a CSV
  file per object, comments, attachments and a backup of one organisation; `admin restore` builds it
  again from the unpacked folder. An admin gets the same file on the organisation screen
  (`/_admin/take-out`): made in the background, kept for two days, given for the password only.
  Platform schema 29. Changes to people, roles, password links, API keys and sign-in rules need a sign-in
  of the last ten minutes or `POST /_auth/confirm` (`AU018`); nobody makes a password link or resets the
  second step for themselves as an admin. Wrong passwords sent at the same time are all counted.
  `admin set-password <email>` sets a password as the operator.
- **Fixed:** a restored backup lost the counters of record names, so that the next numbered record was
  refused (DA014). Backups hold them now; from an older backup they are counted again.

## 0.2.0 — 2026-12-18 (a candidate, never tagged)

Phases 10–13 after 0.1.0: spec language v2, integrations, UI flexibility and production
hardening (step history in docs/history/faz-10.md … faz-13.md).

### Upgrading
- **Breaking:** the `width` of a dashboard or page block is now `span` (same numbers, D-147);
  `specdesk check` reports the old key as `SD010 unknown key 'width'`. This is the only change
  the 0.1.0 examples needed; the rest of a 0.1.0 spec checks unchanged.
- The platform tables go from schema 2 to 7 (table below) on `serve --migrate` or `db apply`.
  Run `specdesk upgrade <dir> --check` first and take a backup; see "Upgrading" in the deploy
  guide. A database written by an older specdesk is upgraded in the tests on every run.

### Spec language v2 (Phase 10)
- Reports over child-table rows (`lines.item`, `sum:lines.quantity`) and conditional or
  signed measures (receipt +, issue −); report views in the menu; exclusive bounds.
- Links by title or unique key in data tools, imports and the API, not only by id.
- The studio edits `extend:` files and shows package objects read-only; package assets are served.

### Integrations (Phase 11)
- Email notifications leave the outbox through SMTP (`SMTP_URL`, `MAIL_FROM`) with retries
  and a dead-letter state.
- Outgoing webhooks in app.yaml, signed with HMAC (`WEBHOOK_ALLOW_PRIVATE` for local
  targets); integration API keys with their own roles, object limits and rate limits;
  integrations page for admins.
- The agent eval runs across model families through OpenRouter.

### UI flexibility (Phase 12)
- App theme in app.yaml (colors, shape, type, logo) with checked contrast.
- Page grid with sections, tabs and headers; timeline, progress, image, gallery, period
  compare and embedded-record blocks; the studio edits the layout.
- App components by name: custom page blocks and field widgets, bundled into the served UI.
- Visual pass: every main screen captured in light and dark, desktop and phone, checked by
  axe each night; charts with one checked palette.

### Production hardening (Phase 13)
- Sign-in with OpenID Connect (`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`,
  `OIDC_NAME`, `OIDC_AUTO_CREATE`); password sign-in can be turned off (`PASSWORD_LOGIN`).
- Scheduled backups (`BACKUP_DIR`, `BACKUP_SCHEDULE`, `BACKUP_KEEP`); `specdesk admin backups`.
- Prometheus metrics at `/metrics` (`METRICS`, `METRICS_TOKEN`); `x-request-id` on every
  answer; OpenTelemetry traces (`OTEL_EXPORTER_OTLP_ENDPOINT`,
  `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS`, `OTEL_SERVICE_NAME`).
- Several server processes on one database: shared rate limits, a migration lock, and a
  two-replica example behind Caddy (deploy/replicas).
- `specdesk upgrade <dir> --check`.

### Platform schema versions
Stored in `sd_core.meta` (`platform_schema`); a newer specdesk upgrades older databases.

| Version | Since | Change |
| --- | --- | --- |
| 1 | Phase 8 | platform tables before `sd_core.meta` |
| 2 | 0.1.0 (Phase 9) | `users.lang`, audit transitions, `sd_core.meta` |
| 3 | Phase 11 | outbox retries |
| 4 | Phase 11 | outbox responses |
| 5 | Phase 11 | integrations (inbound keys, webhooks) |
| 6 | Phase 11 | API key rate limits |
| 7 | Phase 13 | rate limits and login failures shared between processes |
| 8 | 0.3.0 (Phase 15) | record comments |
| 9 | 0.3.0 (Phase 15) | record assignments |
| 10 | 0.3.0 (Phase 15) | proposals, agent keys, audit proposal_id |
| 11 | 0.3.0 (Phase 16) | saved filter columns and density, list_defaults |
| 12 | 0.3.0 (Phase 20) | deactivated members, password links |
| 13 | 0.3.0 (Phase 21) | audit of restores |
| 14 | 0.3.0 (Phase 21) | report emails; HTML of an email |
| 15 | 0.3.0 (Phase 23) | records that come back |
| 16 | 0.3.0 (Phase 23) | corrected records in the audit log and proposals |
| 17 | 0.3.0 (Phase 24) | reminders sent, once per record, rule and date |
| 18 | 0.3.0 (Phase 24) | approvals given by several people, and their entries in the audit log |
| 19 | 0.3.0 (Phase 24) | stand-ins; on whose behalf something was done |
| 20 | 0.3.0 (Phase 24) | addresses of calendars for other programs |
| 21 | 0.3.0 (Phase 25) | imports, and the import an audit entry belongs to |
| 22 | 0.3.0 (Phase 25) | files of report emails |
| 23 | 0.3.0 (Phase 25) | details of the organisation |
| 24 | 0.3.0 (Phase 25) | records sent by email |
| 25 | 0.3.0 (Phase 26) | second step of the sign-in |
| 26 | 0.3.0 (Phase 26) | sessions and sign-ins |
| 27 | 0.3.0 (Phase 26) | erased personal data in the history |
| 28 | 0.3.0 (Phase 26) | keeping times that are on |
| 29 | 0.3.0 (Phase 26) | files with everything of an organisation |
| 30 | 0.3.0 (Phase 27) | index for the newest activity of an object |
| 31 | 0.3.0 (Phase 28) | emails that go by themselves |
| 32 | 0.3.0 (Phase 31) | numbers past their limit |
| 33 | 0.3.0 (Phase 31) | silencing one of them |
| 34 | 0.3.0 (Phase 32) | chained history |
| 35 | 0.3.0 (Phase 34) | alerts of signals |
| 36 | 0.3.0 (Phase 35) | alerts of a record silenced |
| 37 | 0.3.0 (Phase 35) | what the nightly look at the history found |
| 38 | 0.3.0 (Phase 36) | the kind of file of a report email |
| 39 | 0.3.0 (Phase 36) | notices of signals counted for all servers; keys of signals silenced for a time |
| 40 | 0.3.0 (Phase 38) | what the titles of notices are made of |
| 41 | 0.3.0 (Phase 38) | the last labels of steps and options, for the history when they have gone |
| 42 | 0.3.0 (Phase 41) | what objects and fields were called before |

## 0.1.0 — 2026-12-15

First release: the platform from spec to running app, built in Phases 0–9
(step history in docs/history/, decisions in docs/DECISIONS.md).

### Spec and checks
- YAML spec for apps, objects, fields, permissions, views, workflows and hooks; `specdesk
  check` reports `file:line CODE message` with a hint; `specdesk explain <code>`.
- Field types incl. links (with filters and fetch), child tables, select, money with an app
  currency, files; computed fields in a small expression language; naming series.
- App packages: a `specdesk.yaml` manifest, `use: [name@range]`, `extend:` files, package
  hooks; `specdesk package new|check`, `specdesk add`; a bundled `contacts` package.

### Data, API and logic
- PostgreSQL schema derived from the spec, migration plans with destructive-change guard;
  PGlite for tests and local use.
- Record service with validation, soft delete, audit log, row-level `own` access, multi-tenant
  records (tenant_id on every row); REST API with OpenAPI, sessions and API keys.
- Hooks in TypeScript bound by name; workflows with roles and notifications; scheduled jobs;
  in-app notifications (email is queued in an outbox; no sender yet); CSV/JSON import and
  export.

### User interface
- React UI derived from the spec: list, form, child tables, kanban, calendar, master-detail,
  dashboards (KPI, charts), custom pages, saved filters, bulk actions, command palette.
- Reports with groups, measures and totals; print layouts and PDF; attachments; TR + EN.
- Every screen renders as text (`specdesk render --text`) for tests and agents.
- Low-code studio (`serve --studio`): edits the same YAML files, shows the migration first.

### Agents
- `specdesk mcp`: the app as MCP tools (read, write, patch, scaffold, check, render, data,
  db, packages); `specdesk guide` / llms.txt under 4 KB.
- Eval suite of 12 tasks; with a real model 36/36 runs pass at a median 7.8k tokens per task.

### Operations
- Docker image and compose example; production config from environment (`PORT`, `HOST`,
  `DATABASE_URL`, `FILES_DIR`, `PUBLIC_URL`, `LOG_LEVEL`, `TRUST_PROXY`, `SPECDESK_PACKAGES`,
  `DEMO_RESET_MINUTES`); backup and restore
  with a schema version check; demo mode with scheduled reset; docs site with generated reference pages.
- Nightly checks: PostgreSQL tests, browser smoke test, container end-to-end, benchmark on
  100k orders (list p95 well under 200 ms, first paint well under 1.5 s).

### Known gaps
- Reports cannot aggregate child-table rows; link values are record ids in data tools (see
  examples/inventory/README.md).
- The studio does not edit `extend:` files; package assets are not served.
