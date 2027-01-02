# Concepts

An app is a folder:

```text
app.yaml              name, roles, languages, company
objects/<name>.yaml   one object: fields, permissions, hooks, workflow
views/<name>.yaml     the views of an object (list, form, kanban, report, ...)
views/_app.yaml       the menu and dashboard pages
hooks/<name>.ts       business rules called by name from the spec
assets/               logo and other files for print formats
```

`specdesk schema` prints the whole spec language on one page; `specdesk schema views`
and `specdesk schema workflow` cover views and workflows.

## Objects and fields

An object becomes a table with `id`, `tenant_id`, `version` and audit columns added.
Field types are `text`, `longtext`, `int`, `decimal`, `money`, `bool`, `date`,
`datetime`, `select`, `multiselect`, `link`, `attachment` and `table` (child rows such as order lines).
Fields can be `required`, have a `default`, be `computed` from an expression
(`qty * price`, `sum(lines.amount)`, `hours_between(created_at, closed_at)`) or `fetch` a value from a linked record
(`fetch: course.price`), also over a second link (`fetch: session.course.price`). A fetched value is copied
when the field is empty on save and stays as it is, as a price must when the course gets dearer.

Expressions count in days: `due - lent_on` is the days between two dates, `lent_on + tool_days` and `today() + 60` are dates. So
no code is needed for `set: { due: lent_on + tool_days }` on a transition, or for the rule under `checks`
`promised <= today() + 60`. Days are whole numbers: part of a day is left out. `weekday(back_on)` is 1 on a Monday and 7 on a Sunday, so
`if(weekday(back_on) >= 6, 5, 0)` is what a weekend costs; `month(d)` and `year(d)` are numbers too. With an empty date the result is empty. Between
two times (`datetime`) `hours_between(a, b)` counts, and `add_minutes(starts_at, length)` is when a visit of so many minutes ends.
`add_months(given_on, 12)` is the same day a year later; where a month has no such day, it is its last one. `ceil(weight / 10)` rounds up,
`floor(x)` down, `round(x, 2)` to the nearest.

A value the app works out but a person may change is one field, a `default` that starts with `=`:

```yaml
# objects/loan.yaml
due: { type: date, required: true, default: "= lent_on + tool_days" }
```

The form shows the value as it is worked out and says so; whoever types another day sees both, and takes the worked out
one back with one click. The rules:

- An empty field gets its value on save, from every side: form, import, API, hook. So it cannot be left empty on purpose.
- As long as nobody typed another value it follows the fields it reads, also counts of other records. A typed value stays.
- The record does not store which it is: a value that is what the expression gives counts as worked out.
- `today()` in it is the day the record was made, so a value of last week does not move.
- A copy or a correction of the record takes a typed value along and works out the others again.
- `db apply` leaves the records there are as they stand; an empty one is filled when it is saved next.
- It goes with the types `int`, `decimal`, `money`, `date`, `datetime`, `text`, `longtext` and `select`. `check` finds a wrong
  place (SD062), type or name.

Lines of a table take it too, and read the fields of their own line:

```yaml
discount: { type: money, default: "= if(qty >= 10, qty * price / 10, 0)" }
```

A line reads the record it is in as `<object>.<field>`, in a `default` and in `computed`:

```yaml
# objects/order.yaml
guests: { type: int, required: true }
lines:
  type: table
  fields:
    dish: { type: link, to: dish }
    portions: { type: int, default: "= order.guests" }
```

Change the guests, and the portions nobody typed follow, whether the lines are sent along or not. It takes the fields that are typed or
fetched, not those the record works out itself (`computed`, `= …`, counts, `live`): those come after the lines.

Lines are sent whole, with every value. So one that comes back as it was, and was worked out then, follows; send another value to
type one, or leave it out to have it worked out again.

Another link keeps the old value too, unless the field says `refetch: true`:

```yaml
# objects/job_line.yaml
translator: { type: link, to: translator }
rate: { type: decimal, scale: 2, fetch: translator.rate, refetch: true }
```

Given to another translator, the line takes the new one's rate; one typed along with the change stays, and a new rate of
the translator changes no line. It works in rows of a table too.

To only show a name, no copy is needed: views take `session.course.name` as it is ([Views](#views)). For a filter, a
search or a formula it takes a field. With `live: true` that copy follows its source:

```yaml
# objects/booking.yaml
course_name: { type: text, fetch: session.course.name, live: true }
```

A new name of the course, or another course on the session, reaches the bookings in the same save, with the
formulas and sums that read it. Nobody types such a field, so it takes no `required`, `default` or limits: the
source has the rules. Some points:

- A record in a [locked state](#workflows) keeps what it says; it catches up when a transition opens it again. So
  does a [part](#parts-of-a-record) of a locked record, but for what it copies from that record itself.
- Whoever reads the record reads its copies, also when they may not open the source. `check` refuses a copy that
  shows a field to a role that cannot read it there (SD048).
- The copying records get no new version, history entry, webhook or hook call; open screens show the new value.
- It copies from where the value stands: not from another copy that follows, not from a count, and not in table rows.
- The migration fills a new one. Turning `live` on for an old field writes the values of today over what is there.
- A personal value that was erased in the record does not come back. Erased at the source, it goes from every copy,
  also in locked records; pick the copying records too, so that their history loses it.

An `int` can count the records that link here and an `int`, `decimal` or `money` can sum one of their fields:

```yaml
# objects/session.yaml, where booking has a link `session`
seats_taken: { type: int, count: booking, where: status=confirmed }
seats_left: { type: int, computed: seats - seats_taken, min: 0 }
income: { type: money, sum: booking.price, where: status=confirmed }
```

The platform keeps these right after every change, transition, delete, restore, import and correction, also when
a link moves to another record; lists sort and filter by them. `via` names the link when a booking links to
sessions more than once. A limit on the formula (`min: 0`) refuses the booking that is one too many (DV028),
also when two people take the last seat at the same moment. Some limits:

- `where` reads the counted record only, without `$user`, `$now` or `$today`, as the value is stored.
- A count does not run over another count, and money in several currencies is not summed: a report converts it.
- A new count makes no new version of the record, no history entry, webhook or hook call; open screens show it at once.
- The migration fills the counts of old records. It stops when a record breaks a limit and names it.

Rules between fields stand under `checks` in the object file:

```yaml
checks:
  end_after_start:
    must: ends_at >= starts_at
    message: { en: A session cannot end before it starts, tr: Oturum başlamadan bitemez }
  room_when_open:
    must: status != 'open' or room != null
    message: { en: An open session needs a room, tr: Açık oturumun salonu olmalı }
    field: room
```

`must` is a formula like that of a computed field, over the values of one record and its rows. When it does not
hold, the record is refused (DV029) with the `message`, at `field` (the first field of the formula when left out).
The form says it while somebody types; the API, imports, transitions, hooks and public forms ask the same rule.

- An empty value breaks no rule: `ends_at >= starts_at` passes without an end. `room != null` asks for a value.
- A rule is asked for a new record and when a value it reads changes. An old record that breaks it, or one whose
  day is over (`starts_on >= today()`), can still be worked with. `specdesk db plan` tells how many records break
  a rule and names one (not for rules with `today()` or `now()`); nothing stops and nothing is changed.
- A rule over a count or a copy that follows is asked when that changes as well: `taken <= seats` refuses the booking
  that is one too many (DV028). A record that broke it before stands in nobody's way.
- A day and a time compare by the day in the app's time zone.
- A rule may read a field that not everybody may read. The server asks it for everybody, so the refusal tells
  them something about that value; its message is then not put at the hidden field.
- The studio has them under "Rules between fields" of an object: two fields and a comparison to pick, or a formula.
  It tells how many records of your organisation break a rule before you save it (it looks at the newest 20,000).
  A rule follows a renamed field and goes with a deleted one.
- For limits over other records use a rule with `none` (below) or a count with `min`, for a value on its own `min`, `max`, `required` or a `pattern`.

A rule can also ask that no other record is there. `{customer}` is a value of the record that is saved:

```yaml
# objects/loan.yaml
checks:
  nothing_overdue:
    none: loan
    where: customer={customer}&status=lent&due[lt]=$today
    on: [lend]
    message: { en: This customer has an overdue tool, tr: Bu müşteride gecikmiş bir alet var }
# objects/booking.yaml
checks:
  room_free:
    none: booking
    where: room={room}&starts_at[lt]={ends_at}&ends_at[gt]={starts_at}
    message: { en: The room is taken then, tr: Salon o saatte dolu }
```

- With `on` these transitions ask it, and a change of a value `where` names once the record is where they lead; without, a new record does,
  and such a change at any time. A record that comes back from the deleted ones asks as well. The record itself does not count, nor do
  deleted and corrected ones. An empty value breaks no rule.
- "One confirmed order for a hall and a day" is `none: order`, `where: hall={hall}&day={day}&status=confirmed`, `on: [confirm]`.
- It counts records that the person may not see, and the refusal says the `message` only. The server asks it at the save, not the form.
- Of two people who save at the same moment the second one is refused, also when two objects exclude each other. A record that begins to meet
  the filter by a change of its own is asked when it is of the same object and the rule has no `on` (a booking that is opened again);
  one of another object, or one that only the day makes overdue, is not looked for.

A text can have to look a certain way, and fields can be unique together:

```yaml
object: booking
fields:
  code:
    type: text
    pattern: '[A-Z]{2}-\d{4}'
    pattern_message: { en: Two letters and four digits like AB-1234, tr: AB-1234 gibi iki harf ve dört rakam }
  room: { type: link, to: room }
  starts_at: datetime
unique: [[room, starts_at]]
```

`pattern` describes the whole text with the usual signs of a regular expression (`[A-Z]`, `\d`, `\p{L}`, `|`, `( )`,
`?`, `*`, `+`, `{2,4}`). A text that does not fit is refused (DV030) with the `pattern_message`, in forms, the API,
imports, hooks and public forms. The form says it as soon as the text can no longer fit, not while it is half typed.

- Looking around (`(?=..)`, `\b`) and repeating what a group found (`\1`) are not there (SD060). In return no pattern
  can take long, however it is written. A text with a pattern has at most 2,000 characters.
- An empty value is not asked; use `required`. An old record with another text stays until that text changes;
  `specdesk db plan` counts them.

`code: qr` or `code: code128` on a text draws it under its value, on forms, prints and PDFs. On a `print` or `form`
view it stands for the record: `qr` is its address, `code128` its number.

```yaml
# objects/item.yaml                      # views/item.yaml
sku: { type: text, code: code128 }       label: { type: print, header: [sku], code: qr }
```

- The camera of a phone opens the address; who is not signed in signs in first and is then on the record.
- A scanner that types like a keyboard is used in the search (Ctrl+K): the code and its Enter open the one record that
  has it. So a field with a code has to be in the object's `search`, when it has such a list (SD061), and `code128` of a
  record needs a `naming` (VW021).
- Code 128 takes up to 44 letters without accents, digits and signs, a QR code up to 331 bytes. A value that does not
  fit is shown as text alone.
- PDFs take the address from `PUBLIC_URL`, else the one they were asked at. PDFs in emails that go by themselves and of
  `specdesk print` have no code of the address without `PUBLIC_URL`.

`paper` or `sheet` makes a print view a label instead of a page. All sizes are in millimetres.

```yaml
# views/item.yaml
roll:  { type: print, header: [sku], code: qr, paper: { width: 62, height: 29 } }                 # a label printer
shelf: { type: print, header: [sku], code: qr, sheet: { columns: 3, rows: 8, margin: [13, 7], gap: [0, 2.5] } }
```

- `margin` and `gap` take one number, or two: top and bottom, then left and right. The size of a label is what they
  leave of A4 or Letter.
- A label says its title and number, the `header` and the filled fields of `sections`, a line each, as large as they
  fit. What finds no room is left out, long lines end in `…`, and nothing crosses the edge;
  `specdesk render --text <app> /item/@1/print/shelf` says what was left out. A code too small for a reader is not
  drawn.
- Choose records in a list and press **Print**: one PDF of up to 500 records, on labels or a page for each. On a sheet
  that is partly used, choose the first free place. In the API it is `POST /<object>/_pdf` with
  `{ids, view, lang, paper, first}`.
- In the printer's window choose the size of the label and 100 %: "fit to page" moves the labels.
- A label with `paper` also comes as **ZPL**, the language of label printers: choose **Label printer, 203 or 300 dpi**
  on the print page or when printing several, and send the file to the printer as it is (its raw port, or a queue that
  changes nothing). The printer draws texts and codes itself, so each bar is a whole number of dots wide. Lines and
  cuts are those of the PDF. Letters its font may lack (Cyrillic, Greek, Arabic …) are sent as pictures. A code too fine
  for the printer is refused (DA024). `specdesk print <app> item @1 --view roll --format zpl --dpi 300 --out label.zpl`;
  in the API `zpl=203` or `zpl=300` beside `lang`.
- This was made from the published language and read back by a renderer in the tests. **It was not tried on a printer**:
  print one and read its code before you print a roll.

`draft: [draft, pending]` on a `print` view names states of the workflow in which DRAFT (TASLAK) stands across every
page: on the print page, on paper and in the PDF, so in every email that carries it. A reason of the app is a condition:
`draft: { states: [open], where: total[gt]=300&checked=false }` says it in the state `open`, and in every state for a
large job nobody has checked; one of the two is enough. Everybody who may read the record has to be able to read the fields
of the condition (VW022), or the print would not say it to some. A label has no room for the word.

`unique` on the object lists groups of fields. No two records have the same values in all fields of a group, also when
two people save at the same moment (DA014, at the first field of the group; who may not `read` one of them hears only
that the values are used, which still says that such a record exists). For one field write `unique: true` there.

- A record with an empty value in the group is not compared, and a deleted one does not count.
- An index cannot be made around records that are already the same: `specdesk db plan` counts them and names two, and
  `db apply` changes nothing until they are corrected (MG013).
- `scaffold --from-db` takes over unique keys of several columns.

A `multiselect` holds several of its `options` (`tags: { type: multiselect, options: [login, email] }`),
shown as badges and picked with checkboxes. It is a list in the API (`["login"]`) and `login, email` in
CSV and text. `tags[has]=login,email` finds records with any of them, `tags[null]=true` those with none;
it is not sorted, grouped or used in expressions. A `text` field with commas can become one: the
migration splits it and stops at a word that is not an option.

Every record belongs to a tenant: one database serves many companies, and no query can
reach another tenant's rows.

Lists take a small query language: `status=draft`, `qty[gte]=5`, `name[like]=bolt*`,
`sort=-order_date`. A select sorts by the order of its options: with `[low, normal, high]`,
`sort=-priority` starts with high. `q=steel bolt` finds records where every word appears in one of the
object's search fields (no case); without a `sort`, records whose title starts with the
words come first. The search fields are `search: [fields]` in the object file, by default
the record name, the title field and the text fields. The same `q=` works on exports,
aggregates and the MCP `data` tool; in the app it is the search box above each list (`/`
focuses it, Esc clears it), kept in the URL and in saved filters, and link pickers search the
same way. `GET /api/v1/_search?q=` searches every object you may read and returns a few hits
per object (`render --text /_search?q=...`; MCP `data` list with `object: *`). The command
palette (Ctrl/Cmd+K) shows those hits under its commands and, when empty, the records you
opened last.

A filter can ask for a field of a linked record, over one link or two: `machine.hall=north` finds the faults of the machines in
the north hall, `machine.site.city=Bonn` those of the machines on a site in Bonn, `machine.hall[null]=true` those whose machine has no hall, or that have no machine. It works in the address
of a list, in counts, exports, saved filters and in the `filter` of views and page blocks, with the same operators. The
filter bar offers such a field when the view shows it, as a column, on its cards or as a group. The linked records are read
with the reader's own rights: one they may not see counts as no link, and a field they may not read is unknown. Sorting,
measures and rules of a form ask fields of the record itself.

Filter values can depend on who asks and when, in views, page blocks, saved filters and API
calls alike: `$user` on links to `user` (and `created_by`, `updated_by`), `$now` on
date-times, `$today` on dates and date-times. The times take an offset in hours, days or
weeks: `assigned_to=$user`, `due_at[lt]=$now`, `due_date[lte]=$today+7d`,
`created_at[gte]=$now-4h`. On a date-time `$today`, or a day such as `2026-12-24`, means that whole
day in the app's [time zone](#time-zone): `=` is during it, `[lte]` until its end, `[gt]` after it.

`$week`, `$month`, `$quarter` and `$year` are the first day of the period today is in, `$month-1` that of the month before and
`$year+1` that of next year: `order_date[gte]=$month` are this month's orders, `order_date[gte]=$month-1&order_date[lt]=$month`
those of last month. The number counts whole periods, so there is no `$month-7d`. A week begins on Monday. `order_date=$month`
asks for that one day only.

`specdesk check` checks every filter value in the spec against
the field's type.

Lists, exports and counts of the API have four more, by which charts lead to their records: `status[was]=sent,won` finds the
records that were ever in one of these states by their history and `status[never]=won` those that never were, both on the
field of the workflow; `created_at[weekday]=1,2` (1 is Monday) and `created_at[hour]=09` ask for parts of a date on the
app's clock. They work in the address of a list and in saved filters, not in views, rules and conditions of the spec.

A link field's own filter can also use the record being edited:
`contact: { type: link, to: contact, filter: "customer={customer}" }` offers only contacts of
the chosen customer. The value is a field of the same record; in a child row, the row's own
field first, then the parent's. It may come from another record: with `project: { type: link, to: project, fetch: request.project, live: true }`
a line is offered only positions of its request's project, once the request is chosen. While that field is empty its condition is left out. A save
that does not match is refused (DV013), also when the customer changes and the contact does
not; the form empties the contact then. A later change in the other record does not ask again: a rule under `checks` does.

A saved filter can also keep the list's columns (order, width) and density: it is then a
list view. Each user may make one view, their own or a shared one, the default of an
object's list; it applies when the list opens without a query, and the spec's view stays
the fallback. A column the spec no longer has is left out and the list says so.
On the list page, "Columns" picks, orders and sizes the columns and the density; the
changes stay on screen until saved as a new view or into the view in use.

By command, for somebody who sets an app up for others: `specdesk data saved <dir> "/rent?open[gt]=0" --name Arrears --shared
--default --user <email>`. The same name again changes the list, `"/rent/views/arrears" --every month` asks for a report by
email, `"/viewing/views/week"` gives a calendar address; without an address the command lists what the person has. All of it
belongs to the person of `--user` and is checked with their rights.

**Copy** on a form, on one selected list row or with the key C opens a new, unsaved form with the
values and table rows of a record. The record number, the workflow state and readonly, `unique` and
file fields stay behind, and so does what says `copy: false`: a measured value, a note about one day; the form says which filled ones did.

### Rates in percent

```yaml
# objects/contract.yaml
retention: { type: decimal, scale: 4, format: percent, min: 0, max: 1 }
kept: { type: money, computed: total * retention }
```

A rate is stored as the fraction, so formulas need no `/ 100`, and people see and type percent: `0.05` reads `5%` (`%5` in
Turkish) and is typed as `5`. That holds for forms, rows, lists, reports, charts, prints, filters and Excel files. Limits,
defaults, filters in the spec, hooks, the API and CSV files have the fraction; `specdesk check` warns of `max: 100` (`SD064`).
`scale` counts the places of the fraction: `4` holds `12.55%`.

An import takes `5%`, `%5`, `0.05` and a cell Excel shows in percent. A bare `5` may be 5% or 500% and is a problem of its line.
Pasted into the rows of a form a bare `5` is 5%, as if typed, and `0.05` is the fraction; what came out is seen before the save.

### Parts of a record

Rows of a `table` belong to their record. When they need more, such as a page of their own, comments, or rules
about who sees them, they are an object with a link that says whose part they are:

```yaml
# objects/job_line.yaml
job: { type: link, to: job, required: true, belongs: true }
```

- While the state of the job is [locked](#locked-states), or a corrected one took its place, its lines are
  not changed, added, moved there or deleted: `409 DA019`, `locked with job J-101 in state 'paid'`. Transitions of a line go on.
- Who deletes the job deletes its lines too, and restoring it brings back those that went with it. Hooks of
  the lines run. No right to delete single lines is needed; a line that is locked by its own state keeps the job.
- An object has one such link, to an object that is no part itself (SD063). `check` warns while no form of the job names its lines (VW025).
- The form of the job has its lines as rows when its `related` names them: typed there, also before the first save, and saved with
  the job in one go or not at all. Enter in a cell goes to the next row or makes one, Tab at the end makes one, and cells copied from a
  sheet go into the rows from that cell on. Each line is checked as if it were saved alone, with the rights, rules and hooks of its object, and what is
  wrong with one stands at its cell. They stay a list with pages of their own above 100 lines, without the right to change the job, for an object with amounts in
  its own currency, and when a required field cannot be typed in a cell (a file, a table).
- Programs save both with `_parts`, in `POST` and `PATCH` of the job (at most 500 rows). A row with `id` and `version` changes a line, with
  `_delete: true` it takes it away, and without `version` it makes one. Errors name the row: `job_line[2].quantity`.

  ```json
  { "name": "Roof", "_parts": { "job_line": [{ "text": "Nails", "quantity": "3" }] } }
  ```

- The form of a line says with what it is closed, the job offers no new one, and the question before a delete counts
  what goes along.
- [Correcting](#correcting-a-closed-record) the job copies its lines to the corrected one, in the state they are in, without files
  and `unique` values. Whose they are and who ran which step on them stays; no hook, rule or email runs for the copies. A `unique`
  that the copies would break is an error of `check`: write it with the link, `unique: [[job, number]]`. Those of the old job stay with it; reports, tiles, boards, calendars and counts leave them out
  (a list does with `_current=true`).

A record that others need is not deleted: as long as live records have a required link to it, also in rows of a
table, the answer is `409 DA025` with how many and three of their names. An optional link is no such need; it goes on
showing the name. Hooks are not asked. Taking an import back is refused also for parts that came since.

## Permissions

Each object lists what each role may do:

```yaml
permissions:
  buyer: [read, create, update, delete]
  approver: [read, update]
  requester: [read]
```

`all` stands for every action. The API, the UI and the agent tools apply the same rules.

`where` limits a role to the rows that meet a filter, for every operation it lists:

```yaml
permissions:
  requester: { ops: [read], where: status=published }
  agent: { ops: [read, create, update], where: "assigned_to=$user&status[ne]=closed" }
  trainer: { ops: [read], where: trainer.user=$user } # sessions whose trainer is this person
  lead: all
```

The path may go over one or two links (`session.trainer.user=$user`); the linked record is looked at each
time, so another person at the trainer changes the rows at once. An empty link meets `[ne]` and `[null]=true`
only. Open screens hear of changes of the record, not of those of the linked one: they show them when
they load again.

It may also start in a table: `where: lines.translator.user=$user` shows a job to everybody who has a line in it.
One row that meets it is enough, so it takes `=` and `[in]` only, and one rule asks the rows of a table once.
Whoever sees the record sees all its rows. Where they should see their own only, make the lines
[parts of the record](#parts-of-a-record) with a rule each: `line.translator.user=$user` at the job (the name of the
object that belongs to it), `translator.user=$user` at the line.

The rows may also hang on a linked record: `where: tour.tour_guide.guide.user=$user` at a traveller shows the guides of a
tour its travellers. A path has at most three steps before its field, and asks the rows of one table; longer ones, or two
tables at once, need a value copied nearer with `fetch`. The role has to read every field on the way. A rule about
the very records of its object (`tour.tour_guide.guide.user` at `tour_guide`) is for reading only: who could add one would let themselves in.

The rule holds in lists, search, reports, exports, files, live updates and links alike; a row
outside it is "not found". With `only: own` beside it both must hold; the rows of several roles
add up. It takes `field=value`, `[ne]`, `[in]`, `[has]` (multiselect), `[null]` and, on numbers and dates, `[gt]`,
`[gte]`, `[lt]`, `[lte]`. A created or updated record must still meet the rule (PE004); a
workflow transition may move a record out of the rows. Whoever
reads a record only through `where` and may not update it sees neither its older values nor
proposals for it. Notifications go to the roles a workflow names, as far as these people may open the record.

A role counts on the rows it covers and on no others. Somebody who is `editor` on one site and `approver` on another has both
roles, and approves on the second site only, when the sites say who is what there:

```yaml
permissions:
  editor: { ops: [read, create, update], where: site.editors.user=$user }
  approver: { ops: [read], where: site.approvers.user=$user }
```

So it is with transitions, approvals, stand-ins and corrections. The `read` and `write` roles of a field do not look at
the record: who has the role sees the field on every record they may open. Keep such fields in a record of their own, with a rule of its own.

`read` and `write` on a field list the roles that may see and set it, among those that may read
and write the record:

```yaml
fields:
  internal_notes: { type: longtext, read: [agent, lead] }
  priority: { type: select, options: [low, high], default: low, write: [agent, lead] }
```

A field a role cannot read does not exist for it: it is missing from records, forms, lists,
exports, prints, history and proposals, and filtering, sorting, searching or grouping by it is
refused. List columns that show it disappear; views, reports and page blocks that filter or
count by it are not offered. Without `write`, whoever reads the field may set it. Setting a field
without the right answers DV009; the form shows it read-only and its default still applies.
`specdesk check` refuses specs that show the value another way (SD048: a computed or fetched
copy, the title, the record name, a notice). 

On the table field they hold for all its rows; on a column for that column alone, so that a foreman writes hours and does not see what they cost:

```yaml
lines:
  type: table
  fields:
    worker: { type: link, to: worker, required: true }
    hours: { type: decimal, scale: 2 }
    wage: { type: money, fetch: worker.wage, read: [office] }
    cost: { type: money, computed: hours * wage, read: [office] }
```

When somebody saves the rows who may not set a column, it stays as it was in the rows they keep, known by the `id` of each; over the API a row without
its `id` is the same one only when nothing else in it changed. A row they add gets the default.

Hooks and webhooks see every field, and field names are not secret (the API description lists
them).

## Views

Views live in `views/<object>.yaml`. `list` and `form` replace the defaults; any other
name adds a tab at `/<object>/views/<name>`:

| Type | Shows |
| --- | --- |
| `list` | columns, sort, filter, page size; `group_by` puts it in groups; `totals` adds up its numbers; `edit: true` lets people type in its cells |
| `form` | sections and tabs, show/require rules, related lists (records that link here, or with `match` those that share a link) |
| `kanban` | cards grouped by a select field; `color_by` marks them by another one |
| `calendar` | records on their dates; `show` lists what an entry says in place of its title; with a `datetime` the week has hours, and entries at the same time stand side by side; `group_by` (a select or link) adds a day with a column for each person or room |
| `gantt` | records from a start to an end on one time line, in groups |
| `tree` | records under each other, by a link of the object to itself |
| `master_detail` | a list with the selected record beside it |
| `report` | groups, measures (counts, sums, averages, shares), totals and a chart; `columns` puts [one group across](#a-group-across) |
| `print` | a print format, also as PDF |

The address of a calendar says what it shows: `/<object>/views/<view>?_mode=month|week|day&_at=2027-01-14`, also for
`specdesk render <dir> "<address>" --text`.

Views name fields of linked records by their path, over one or two links, without a copy on the record. That goes for
columns and groups of lists, columns of trees, fields of a form, cards, entries of a calendar (`show`), groups of reports
and of charts on pages, prints, and
`{session.course.name}` in the texts of emails:

```yaml
views:
  list: { type: list, columns: [record_name, session.course.name, session.starts_at, status] }
  board: { type: kanban, group_by: status, card: [session.course.name, total] }
  plan: { type: calendar, date_field: follow_up, show: [session.course.name, attendee_name] }
  sales: { type: report, group_by: [session.course.category, 'session.starts_at:month'], measures: [count] }
  slip: { type: print, header: [session.course.name, session.starts_at] }
```

- What a reader may not open there stays empty: in a report those records count under "(none)". A view with a
  field that a role may not read is not shown to that role, as with the record's own fields.
- A list can be filtered by them, not sorted. Its file for Excel has them, and people may move or hide such a column.
- They show what the linked record says now. For what must stay as it was, such as a price, or for text that a
  record keeps when it is closed, use `fetch`.
- On a form they stand among the other fields, nobody types them, and they change as soon as another record is picked.
- Each row leads to the list of its records, as a filter goes over the same links. Measures read the record's own fields only.

### A report on paper

"Export" on a report gives a PDF of what is on the screen: the filters in words, the chart, the groups with their subtotals
and marks, the total, and at the top the company as on prints. It stands upright where its columns fit, else across the page.
What is wider than a page comes in parts that repeat the first columns; a number is never cut or wrapped. The API has it
(`GET /api/v1/_reports/<object>/<view>?format=pdf&lang=tr&paper=Letter`), the command line
(`specdesk render <dir> /<object>/views/<report> --pdf <file>`), and [reports by email](email.md#reports-by-email) bring it along.

```yaml
costs:
  type: report
  group_by: [building.city, building]
  measures: ['sum:cost']
  totals: true
  footer: "Checked at {company.name}. Objections within a week."
  sign: [Prepared by, Approved by]
```

- `footer` is a text below the table, with the details of the organisation as on a print. `sign` gives up to four lines to sign
  on, side by side, each with its words below. They stand on paper only, at the end, always with the last line of the table.
- `paper: Letter` in app.yaml makes Letter the paper of the app: of reports, prints, and PDFs that go by email. Without it that
  is A4. Whoever prints can choose the other.

### A group across

`columns` names the one of a report's groups that goes across, so that categories go down and months across:

```yaml
sales:
  type: report
  group_by: [session.course.category, 'session.starts_at:month']
  columns: session.starts_at
  measures: [count, 'sum:total']
  totals: true
```

- With `totals: true` the last column and the last row are the totals, read from the records: an average there is the
  average of all of them, not of the cells. With several measures each month has one column per measure.
- An empty cell means no records. Months without any stand in their place between the first and the last one.
- There are at most 31 columns. Of dates the newest stay and the older ones share "Earlier"; of other groups the
  largest stay and the rest share "Others". Averages and shares are empty there, since they do not add up. A stretch
  of more than 31 months, days or years shows only those with records.
- Dates go from old to new; `sort: -<the date>` turns them round. Options go in their order, names by the alphabet.
  `sort` by a measure puts the rows in the order of their totals.
- A cell, a row and a month lead to their records. The PDF, the Excel file, the CSV file and the email have the same table, and
  on a phone the first column stays in view.

A list with `group_by` stands in groups, each under a heading with its number of records:

```yaml
views:
  by_course: { type: list, columns: [record_name, attendee_name], group_by: session.course, sort: attendee_name }
  by_month: { type: list, columns: [record_name, total], group_by: '-order_date:month' }
```

- It takes a choice, a link, yes or no, a text, a whole number, or a date with a unit (`day`, `week`, `month`, `quarter`,
  `year`), of the record or over links. With `-` the last group comes first.
- Choices stand in the order of the spec, links by the name of the record, and records without a value at the end.
- `sort`, and the column a reader clicks, order the records inside a group.
- The number counts all records of the group under the filters in use and the rights of the reader, also those on other
  pages. A group that began on the page before says so.
- The API has the same: `GET /api/v1/booking?_group=session.course` answers with `groups` beside the rows.

With `totals` a list says what its numbers add up to:

```yaml
views:
  list: { type: list, columns: [record_name, supplier, grand_total], group_by: supplier, totals: [grand_total] }
```

- The sum is over all records of the filter and search, not only over the page, and stands under each group too.
- It is the sum a report over the same records shows, for every role: records a person may not see are not in it, and a
  field they may not read has none. Records that a corrected copy replaced stay in the list but not in the sum.
- Amounts in several currencies are added up in the currency of the app. Without a rate the list says which one is
  missing and shows its rows all the same.
- A total needs a number field of the object that is a column of the list (VW004). A person who hides the column has
  no total either.
- Lists on pages, on a phone, in the text form and as an Excel file have it too. An import leaves the row with the totals out. CSV has none.
- The API has the same: `GET /api/v1/purchase_order?_totals=grand_total` answers with `totals` beside the rows.

With `strip` a line above the list says how many records have each value of a select field, mostly the status:

```yaml
views:
  list: { type: list, columns: [record_name, supplier, status], strip: status }
```

- A click on a part shows only these, another one all of them again. The other parts keep their numbers meanwhile.
- The numbers follow the filters, the search and the rights of the reader: each is the number of records the list then
  has. Values without records are left out.
- On a page the block `status` shows the same, see [Pages](pages.md#data-blocks). Without a network a list has no counts.

With `cards` a list opens as cards, which say the most important things of each record at a glance:

```yaml
views:
  list:
    type: list
    columns: [title, room, starts_at, seats, taken, left, status]
    cards: { number: left, fill: { value: taken, of: seats }, show: [starts_at, room] }
```

- `title` heads the card (default: the title of the record), `status` is its badge (default: the field of the workflow),
  `number` stands large, `fill` is a bar for how full it is and `show` names up to six values. All are optional, and
  each can be a field over a link, `course.name`.
- `of` is a number field or a number, `of: 100`. Without a whole there is no bar; over it the text says `15 of 12 (125%)`.
- The first picture in an attachment field of the record is on its card by itself. `picture` names another field, also one
  of a linked record: `picture: machine.photo`. Who may not read that record sees a card without a picture.
- Cards, lists, boards and forms show a small version of a picture (640 pixels, up to 80 KB), so that a page of photos opens
  fast on a phone; the picture itself opens from its record. The browser makes it when it uploads the picture. For one that
  came by the API or an import, the browser of the first person who sees it and may change the record does; until then
  the picture itself is shown. A program can send one too: `PUT /<object>/<id>/files/<field>/<file id>/small`.
- Filters, search, groups, pages, totals and the selection are those of the list. A button turns the cards into the
  table and back; the browser remembers it for each list. `?_as=table` or `?_as=cards` in an address asks for one.
- A phone has the same cards, without the button. A color that a column gets from `marks` is on the card too.

With `edit: true` people type in the cells of a list, without opening each record:

```yaml
views:
  prices: { type: list, columns: [name, supplier, price, active], sort: name, edit: true }
```

- The right arrow goes from a row into its cells. Enter, F2 or a double click opens one; Enter saves and goes to the
  row below, Tab saves and opens the next cell, Esc takes back. A click on a cell stays in the list; the name of the
  record or Enter on the row opens its form.
- Each cell is saved for itself. What the server refuses stays in its cell with the reason, and the others go on.
- When somebody else changed the same value meanwhile, nothing is written over: the cell says so, Esc shows their
  value, and Enter saves the typed one. A change of theirs to another field stays as it is.
- Texts, numbers, amounts, dates, choices, yes or no and links can be typed in, where the person may write them.
  Computed and read-only fields, states of a workflow, long texts, files, tables, several choices and closed records
  keep their form. A phone always has the form.
- The rows stay in their places until the person leaves the cells; then the list is sorted and filtered anew.

A time line shows work with a start and an end:

```yaml
views:
  deliveries:
    { type: gantt, start: order_date, end: delivery_date, group_by: supplier, color_by: status }
```

- The scale is days, weeks or months. Bars move with the mouse, and so do their ends; with the
  keyboard Space lifts a bar, the arrows move it by a day, with Shift its end, Space saves. On a
  tablet hold a bar, or one of its ends, then move it. The line follows a bar past its edge.
- A move is a normal save: rights, rules and hooks hold, and a refused bar goes back. A field that is
  readonly or computed does not move.
- A record without an end takes one day with a dashed edge; one without a start is not shown. At most
  500 records that start in the range are shown, and 500 that began before it; the screen says so when
  there are more.
- A phone lists the records in the order of their start.

A tree shows records that belong under each other, such as departments, categories or accounts:

```yaml
fields:
  part_of: { type: link, to: warehouse }
---
views:
  places: { type: tree, parent: part_of, columns: [name, code], sort: name }
```

- A level loads when its record is opened. A search shows its hits as one list, each with the record
  above it.
- A link that is the `parent` of a tree may not make a loop: whoever writes it (form, import, API,
  hook, agent), a record under itself or under one of its own is refused with `DV025`. Records that
  already formed a loop before the view was added stand side by side at the top, marked "In a loop":
  open one and choose another record above it. The API names them in `loops`.
- A record whose parent the reader may not see, or that the view's `filter` leaves out, stands at the
  top.
- `GET /api/v1/<object>/_tree/<parent field>?under=<id>` gives one level; without `under` the top.

Dashboard pages with KPI, chart, list and link blocks are defined in `views/_app.yaml`; the page
named `home` is the start screen. An object the menu does not name is still listed in it; to leave
it out, add `hidden: [<object>]` beside `menu:`. Its screens stay reachable: `hidden` is not a
permission.

### Marks: what is out of line

`marks` on a measure of a report say what its number means, with one limit for each tone, and draw a small bar:

```yaml
measures:
  - measure: 'sum:amount where due[lt]=$today'
    label: Overdue
    marks: { danger: '>1000', warning: '>0', bar: true }
```

- The tones are `danger`, `warning` and `success`; a limit is `>`, `>=`, `<` or `<=` and a number (of a share: percent).
  The worst one that holds wins.
- A color never stands alone: `!!`, `!` or `✓` is before the number, and a screen reader says the word. The same signs
  are in the text form, in emails and in the number format of Excel; the numbers stay numbers. CSV has none.
- They look at each row, in a cross table at each cell. Totals, subtotals and what is put together under “Others” have
  none. With `before` they look at the value, not at the change.
- The bar shows how much of the largest number of its measure a cell is.
- `below_peers: 20%` and `above_peers: 20%` need no fixed limit: they warn (`!`) about a number that far or farther from
  the median of its peers, for example the weakest of the shops. Peers are the numbers of the same column; with two groups
  those under the same first group; in a cross table those of the same column of it. Fewer than five say nothing, and the
  note under the report says so; a
  group without a value is neither marked nor counted. The report says what it compared with, on the screen, in Excel, in
  the PDF and in emails; each marked number has its median as a tip. A report that was cut short compares nothing.
  They work on the [bars of a page](pages.md#bars-that-stand-out) too, and not beside `running`.
- `check` refuses limits that contradict each other (VW019): a warning inside a danger, or a number good and bad at once.

A list marks its number columns in the same way, by the name of the column:

```yaml
list:
  type: list
  columns: [item, on_hand, worth]
  marks:
    on_hand: { danger: '<=0', warning: '<10' }
    worth: { bar: true }
```

They stand on the list, on cards on a phone, in list blocks of pages and in the Excel file of the list. A limit is a
fixed number: to compare with another field, mark a computed one (`spare: on_hand - reorder_level`). A bar compares the
rows of one page; in Excel all rows.

### Told at a limit

`watch` beside the marks of a report's measure tells people when a row passes its `warning` or `danger` limit:

```yaml
stock:
  type: report
  group_by: [item]
  measures:
    - measure: 'sum:qty'
      marks: { danger: '<10' }
      watch: { to: buyer, for: 2h, back: 5 }
```

- The platform looks every ten minutes. Everybody with a role in `to` gets one notice, by email too when mail is set up,
  in their language: “Critical: Stock · Bolt: 7.5 (limit <10)”. Rows that pass at the same time share one notice.
- It is told once. Again only when it gets worse, from a warning to a danger, or when it had been well in between.
- `for` (`30m`, `2h`, `3d`) waits until the number has been past its limit that long, so a short peak tells nobody.
- `back` says how far on the good side it has to be before it is over: with 5, a stock at 11 is still low, at 15 not. It
  keeps a number that moves around its limit from telling every time.
- What is open stands on **My work** of the people who are told, and on the report for everybody who reads all of it: the
  value, since when, and below it the last ten that are well again.
- **Silence** (4 hours to 30 days) keeps one row quiet for all of them; the others see who did it and until when. It is
  told again when the time is over and it is still past its limit, or at once when a warning becomes a danger.
- The number is counted once for all, so `check` takes only roles that read every record of the report and all its fields
  (VW020).
- `marks: { above_peers: 20% }` can be watched as well: a warning when a row begins to stand out from the others, over when
  it no longer does, with `back` in the unit of the number. “Warning: Losses · Cellar 3: 6 (20% or more above the median)”.
  The median moves with every row, so a row can stand out because the others changed.
- A row that is not there has no number: an item without any movement is not low. With more than 1000 rows only those that
  are shown are watched.

### This year and the last in a report

A measure takes `running: true` and `before: year` when a group is a date of the object by month or quarter, with the
meaning they have [on pages](pages.md#this-year-and-the-last):

```yaml
spend_this_year:
  type: report
  group_by: [order_date:month]
  measures:
    - { measure: 'sum:total', label: Spend so far, running: true, before: year }
    - { measure: 'sum:total', label: In the month }
  chart: line
```

- `running` counts from 1 January up to the month of the row. `before` makes three columns of one: the value, the same
  days a year before and the change in percent.
- Such a report covers this year up to today, all its measures alike, or the days its filter names: one stretch, as
  `order_date[gte]=…&order_date[lt]=…`. The days stand under the table.
- For the month that is not over, a year before means the same days too; the dashed line on a page shows the whole month.
- A sum of the year so far does not add up over months, so subtotals leave it blank. The total is the year up to the
  last day, and has none when the report covers more than one year.

## Workflows

A workflow moves a record between the states of a select field through named
transitions, each limited to roles and optionally guarded by a condition:

```yaml
workflow:
  field: status
  final: [received, cancelled]
  transitions:
    approve:
      from: pending_approval
      to: approved
      roles: [approver]
      if: grand_total > 0
      set: { approved_by: $user, approved_at: now() }
      notify: [{ to: $creator, title: "{record_name} was approved" }]
```

A new one comes from a line that says how the states lead on, in the studio too:

```bash
specdesk scaffold workflow . order --states "draft > send:sent > accept:accepted | decline:declined, accepted > deliver:delivered"
```

A comma begins another way, `|` branches and `name:state` names the transition. States that nothing leaves are final.

The same command changes a workflow that is there. Without `--states` it prints its line; with a changed line it adds and
removes states and transitions, and says which. A transition keeps its roles, conditions and notices when the line names it, or
gives no name and leads to the same state. The studio shows the line above the transitions and says what another one changes.

```text
$ specdesk scaffold workflow . order
order: draft > send:sent > accept:accepted | decline:declined, accepted > deliver:delivered
$ specdesk scaffold workflow . order --states "draft > send:sent > accept:accepted > pack:packed > deliver:delivered"
wrote objects/order.yaml (workflow on status)
added: state packed; step pack: accepted -> packed (no roles: for all who may change the record)
changed: step deliver: packed -> delivered
gone: step decline (roles); state declined
```

While records are in a state that goes, `db plan` says how many and `db apply` changes nothing (MG014). Say which state they are in
from now on, then apply:

```text
$ specdesk db move . order.status declined=draft --user ann@example.com
order.status: 3 records 'declined' -> 'draft'
moved; the history of each record says so
$ specdesk db apply .
```

The records and the spec can go in one step, all or nothing. A state may become a tick, and a new required field gets its value for
the records there (without one `db plan` and `db apply` stop with MG016):

```text
$ specdesk db plan . --move repair.status:waiting=in_work,parts_due=true --fill repair.shop=Main
$ specdesk db apply . --move repair.status:waiting=in_work,parts_due=true --fill repair.shop=Main --user ann@example.com
```

`db plan` with them does the change and takes it back, so it finds what `apply` would find; on a large database at a quiet hour.
`db move` sets other fields of the same records with `--set <field>=<value>`, where the database has them already.

`db plan` says as well what else the change does to an app in use:

| Said | Means |
| --- | --- |
| `dish.price MG017 2 records have a value that is below min 5: D-001, D-002` | A new `min`, `max`, `gt`, `lt` or `max_length` holds for every record. `db apply` changes nothing until those are corrected in the running app. |
| `! dish: 1 record breaks the rule 'pattern of code'` | A `pattern` and a rule of `checks` leave what is there; they are asked when the value changes. |
| `! dish.code: 3 records are empty and the form requires it there` | The same for `require_if` of a form view: asked for at the next save. |
| `! email dish.made: it was on in 1 organisation and stops: its text changed` | An admin read the email, or the keeping time, as it was. It is off until one reads the new one and turns it on. |

- The same holds for an option taken out of any other choice, also in a row of a table (`order.lines.unit`). `--dry-run` counts and
  writes nothing. Several go at once: `a=b c=b`, or a `--move` for each; a record has one line of history for all of them.
- In a `multiselect` the other options of the record stay; two that become one stand there once.
- It is for all organisations of the database, all or nothing. Steps, hooks, notices and emails do not run. Formulas,
  counts and copies are right after `db apply`.
- Apply soon afterwards: a server that still runs with the old spec does not know the new state.

### Another name

`renamed_from: hall` on an object, or on a field, gives it a new name and keeps everything:

```yaml
# objects/venue.yaml
object: venue
renamed_from: hall
fields:
  seats: { type: int, renamed_from: size }
```

- The migration renames the table and the column, and what the platform knows of them follows in the same transaction: history,
  comments, assignments, approvals, notices, saved views, report emails, proposals, imports, numbers (`H-{###}` goes on), limits of
  API keys, and the keeping times and emails that are on. A rule that says something else than before stops, as always, until an admin
  turns it on again.
- The history shows former changes under the name of today, with the read rules of the field of today, and
  `specdesk db verify` still fits; one that did not fit before does not afterwards either.
- Files stay in the folder with the old name and are found from there. An address with the old name of the object, in an email or a
  printed code, leads to the new one. A program that calls the API under the old name gets AP003 with the hint `it is 'venue' now`.
- What you wrote yourself you change yourself: other objects, views, hooks and programs that name it. `specdesk check` finds those in
  the app.
- `renamed_from` may stay or go once the database is migrated. 100,000 entries of a history take about six seconds.

### Records from before a default

A `default` is for new records. `db plan` and `db apply` say how many records are empty in a field that gets one, and
`specdesk db move . order.priority =low --user ann@example.com` fills them. They say the same of a yes/no field that is empty
where a view, chart or page filters by `=false`: an empty one is neither yes nor no.

Transitions appear as buttons on the form, as API calls and as agent tools.

### Locked states

`locked` names the states whose records nobody changes or deletes, whatever their role:

```yaml
workflow:
  field: status
  locked: [approved, sent, received]
```

Transitions go on (one that asks for a field with `require` may bring its value), and so do corrections
(`amend`) and comments. The API answers `409 DA019`. Hooks and other code of the app still write, for
example the open amount of an invoice.

What is a part of such a record is closed with it when its link says so ([Parts of a record](#parts-of-a-record)).

### Approval by several people

A transition with `approvals` runs once so many people have run it:

```yaml
transitions:
  approve:
    from: pending
    to: approved
    roles: [finance, director]
    approvals: { need: 2, if: grand_total > 50000 }
```

- `approvals: 2` is any two people with one of the `roles`; `approvals: each` is one person of every role.
  With `if`, only records where it is true need more than one.
- A person counts once, and stands for one role, whatever roles they have. `approvals: 1` asks for
  nobody else.
- My work lists what waits for one's approval, with the amount and the buttons to decide there and then. Only steps with `approvals`
  are an approval to it: give a step that one person approves `approvals: 1`, or nobody sees it waiting.
- Every approval meets the same `if` and `require` as the transition; `set`, `hook` and `notify` run with
  the last one, and `$user` is that person.
- An approval counts for the record as it was: any change to it, or another transition, takes the approvals
  back.
- `GET /<object>/<id>/_transitions` tells for each transition who approved and which roles are missing. Until
  the last approval, `POST .../_transition/<name>` leaves the record as it is and answers with
  `_approvals: { need, have, missing, given, mine }`; approving twice is `422 DV027`.
- An agent never approves: what it proposes counts as the approval of the person who accepts it. Code of the
  app ([a hook, a job](#steps-by-code)) runs the transition without waiting.

### Two pairs of eyes

`not_by` on a transition keeps people from it who had a hand in the record:

```yaml
approve: { from: pending, to: approved, roles: [approver], not_by: [created_by, submit, prepared_by] }
```

- `created_by` is whoever created the record, a link field to `user` whom it names, and the name of another transition
  whoever ran it on this record at any time, or gave an approval for it. An order that was sent back and submitted
  again by a colleague still keeps out the first one.
- It holds for whom somebody stands in for as well: neither can the stand-in approve on behalf of the one who prepared
  it, nor the one who prepared it on behalf of an approver. With their own role a stand-in is a second person.
- The button is there and says who can. The API answers `422 DV031`, also for one record of many and for a proposal of
  an agent, where whoever accepts it is the one who approves. Code of the app is not asked.
- A field counts as it is when the transition runs; whoever took their own name out of it is kept out as well. Two people
  together can still change it: give it a `write` that keeps approvers out, or name `created_by` and a transition, which
  nobody writes.
- An integration key is a user of its own: give it a role that approves only when a machine may be the second one.

### Stand-ins

Whoever is away names one person in My work (or `PUT /_stand_in { user, from, to }`), for a year at most.
On those days that person may run workflow transitions for them:

- They use the roles of the person away, on records that both may read. Nothing else changes hands: the
  stand-in edits, creates and deletes only with their own roles.
- The form offers "Approve for Ada" where they could not do it themselves; the API takes `for: <user id>` in
  the body of `_transition`, and `_transitions` answers `for`. An API key can do neither.
- The history says who did it and on whose behalf (`behalf_of`). `$user` is whoever did it.
- For `approvals`, one person counts once: not for themselves and for somebody else, and not beside the
  person they stood in for.
- Notices of transitions go to the stand-in too, and My work lists what waits for the person away.

## Files from other programs

"Import" on a list reads an Excel file or a CSV with commas, semicolons or tabs and checks every row before anything
is written: rules, hooks and rights hold as for a form.

Work under way comes in as it is: an admin ticks "Take the state of the records from the file" (`specdesk data import … --under-way`),
and the state and the readonly fields that steps fill in, such as `finished_on`, are taken for new records. No step runs, so nothing
is approved or asked; hooks on saving do run. What every step into a state requires must be in the file.

- A column goes to the field with its name or label. A name that is close is taken over and shown; for the
  others people choose a field or "Leave out". Texts that are no option of a select are matched in the
  same window. The choices are remembered on the device for the next file.
- Amounts may be written `1234.56` or `1.234,56`, days `2026-12-24` or `24.12.2026`. What may mean two
  things (`1.250` in an amount, `1.450` also in a `decimal` without `scale`, `5,000` in whole numbers of which none shows that they are in groups, `12/24/2026`) is a problem of its line, never a guess.
- A column nobody can write (worked out, copied, a state) is skipped. Where its cells say something else than the records get, the check
  says so with the first lines: a booking of another customer, a job that was done already. Counts of other records are not compared.
- On the command line `--leave Agent` leaves out a column no field has. `data` commands that write refuse a database that is behind the spec.
- Of an Excel file the first sheet is read, plain values only: a formula, a macro, a password or a link to
  another file is refused with its cell. 15 MB and 100 000 rows at most.
- The API takes the same: `POST /<object>/_import` with the file as `text/csv` or `.xlsx`, or as JSON
  `{ csv, columns: { "Shelf": null, "What": "item_name" }, values: { "unit": { "boxes": "pcs" } } }`;
  `?dry_run=true` only checks, `?under_way=true` takes the state from the file. A record that is as the file says already is not written, and counted as unchanged. An Excel file goes into `xlsx` as base64 in place of `csv`.
- The window lists the earlier imports of the object, and "Take back" undoes one as a whole: what it added
  is deleted (and can be restored), what it updated gets its values from before. Rights and hooks hold as
  for a form. If a record was changed since, nothing is written and the record is named. Over the API:
  `GET /<object>/_imports`, `POST /<object>/_imports/<id>/_undo`. A record's activity names the file.

"Export" writes the list as it is filtered, as Excel or CSV (`GET /<object>?format=xlsx`). In Excel amounts
and days are numbers and dates, times stand on the app's clock, and an import reads the file back. In CSV an amount has the
decimals of its currency: `12.50` euro, `1250` yen.

## From the command line

What a person does on a record, a script or an agent does with the same rights and the same rules:

```bash
specdesk data insert shop item --values '{"item_code":"BOLT-10","item_name":"Bolt","unit":"pcs"}' --user ann@example.com --pglite .data/shop
specdesk data update shop item BOLT-10 --values '{"item_name":"Bolt M10"}' --user ann@example.com --pglite .data/shop
specdesk data amend shop purchase_order PO-2026-0007 --user ann@example.com --pglite .data/shop
specdesk data copy shop item BOLT-10 --values '{"item_code":"BOLT-12"}' --user ann@example.com --pglite .data/shop
specdesk data transition shop purchase_order PO-2026-0007 submit --user ann@example.com --pglite .data/shop
specdesk data attach shop purchase_request PR-2026-0004 attachments offer.pdf --user ann@example.com --pglite .data/shop
specdesk data remove shop item BOLT-12 --user ann@example.com --pglite .data/shop
specdesk data restore shop item BOLT-12 --user ann@example.com --pglite .data/shop
specdesk data imports shop item --user ann@example.com --pglite .data/shop
specdesk data undo shop item last --user ann@example.com --pglite .data/shop
```

`copy` makes a new record from another one as the button does: without files, unique values and what the app works out; it says what is
missing. A link in `--values` is the number, the title or a unique value of its record. An update to what is there already says so and
makes no version. An option goes by its value or its label, a user by email or by a name only one has, and a time without an
offset is on the clock of the app. `undo` takes back the import named (`last`: the newest one that stands), all of it or, when a record was changed since, nothing. `amend` puts a correction in place of a record that went on, where its workflow has `amend`. Programs ask the API for the same with `PATCH /api/v1/<object>/<id>?same=keep`.

A local database is open in one program at a time. While its server runs, all of them take `--server http://localhost:3000` in
place of the database and the user, with an API key in `SPECDESK_TOKEN`. So does `specdesk render --text shop /order/@1`:
it prints the screen that the user of the key sees, with live values. And so do
`specdesk data export` and `specdesk data import`, so that a program with a key needs no HTTP of its own.

`data export … --lines <table>` (`&_lines=<table>` in the API) brings the rows of a table field: one row of the file for each, with
its record in front, and one for a record without any. So an amount of the record stands there as often as it has lines.
`--columns name,items.qty` picks from both. As JSON each record has its lines as a list.

### Trying another day

`--dry-run` with `insert`, `update` and `transition` does all of it and takes it back: it prints what would change, who would
hear of it in their language, and the emails as they read. `--at` says what time it is meanwhile, on the clock of the app, for
rules and hooks that look at the day (`ctx.today`, `$today`):

```bash
specdesk data transition shop hire H-2026-0004 return --dry-run --at 2026-10-10 --user ann@example.com --pglite .data/shop
specdesk jobs list shop                                    # jobs, reminders, dated emails, watches
specdesk jobs run shop reminders --at 2026-10-05T07:00 --pglite .data/shop
specdesk jobs run shop sweep --at 2026-10-05 --pglite .data/shop
```

- `jobs run reminders` and `jobs run watches` are always tried and taken back; `--apply` tells people. A job of the app runs for
  real, as before, unless `--at` or `--dry-run` is there.
- Another time is kept only in a folder of its own (`--pglite`): with `--apply`, or `data transition --at` without `--dry-run`. In a
  database that a server may use, `--at` is always a trial.
- An email that no admin turned on is shown too, with a word about it. A watch with `for:` tells nothing at a first look.
- What the database notes by itself (`created_at`, the history) has the real time.
- A trial holds the records it touches, and the next number of their kind, for the seconds it takes: on a database people work
  with, try one record or a quiet hour. It gives way after five seconds of waiting for them. Hooks that call other systems call them.

Who silenced an alert is a name that others read, so a person does it: `specdesk data silence shop <signal or object> <record>`
refuses, and gives the address of the page to do it on.

Here and in the routes of `render`, a record is meant by its number, by a unique value such as a code, by its title when only one has it, by its id, or by `@3`, the third of its list.

An object that gets `naming` later has records without a number. `specdesk db apply` says how many, and
`specdesk db number shop order` gives them theirs, in the order they were made; the history of each says so.

## Calendars in other programs

"Subscribe" on a calendar view makes an address that Google Calendar, Outlook or Apple Calendar can follow
(`POST /_calendars { object, view, query? }`). The filters of the screen go along.

- It shows what its person may read at that moment, from 90 days ago to 400 days ahead, 1000 entries at most.
  A lost role or a closed account empties it; "Take back" in the same window ends it at once.
- It is read only: an entry changed in the calendar program changes nothing here.
- Records keep their entry when they move. Days stay whole days; times are moments, shown in the zone of the
  calendar program.
- The address holds a secret key, shown once and kept as a hash. Whoever has the address sees the calendar.
  specdesk leaves it out of its log; a proxy in front that logs whole addresses should leave out the query
  of `/api/v1/_calendar.ics`.
- Programs ask when they like (Google every few hours); an address answers 60 times an hour. It needs a
  server the program can reach, and a demo gives out none. A person has 20 addresses at most.

## Signals: values that change often

A temperature or the length of a queue changes every few seconds. As a field each change would be a save with its
history. `signals` in app.yaml name such values; they have no table. See [signals](signals.md).

## Hooks

Hooks are TypeScript functions in `hooks/<object>.ts`, bound by event
(`before_save`, `after_save`, `before_delete`, `after_delete`, `after_restore`) or by a workflow
transition. They receive a context to read and write records, fail with a located
message, notify users and attach PDFs. Values a `before_save` hook sets are checked like user
input; await the calls of `ctx.records` (one
you forget still belongs to the write, and fails it if it fails). The server imports the file as is: plain
TypeScript with erasable syntax only, no build step.

`specdesk types <dir>` writes `hooks/_types.d.ts`, the fields of each object as TypeScript. With `HookContext<Objects, 'loan'>` a
wrong field, object or option does not compile, and an editor completes them ([example](reference-hooks.md)). The server never reads
this file. Once an app has it, scaffold, the studio and the MCP write tools keep it up to date, and `specdesk check` warns when it is
behind the spec (HK004), as after an edit by hand.

`specdesk check` compiles the hooks itself, with nothing to install, and names each field, object and option the app does not have,
with its line (HK005): `'custmer' is not a field of loan`. It does so for a hook without types too. One that uses `Objects` is read as
typed code, so it is told of empty values and wrong kinds as well. These are warnings: the app runs.

### Steps by code

A job that starts a lease on its day runs the same step as the button:

```ts
export async function daily(ctx: JobContext<Objects>): Promise<void> {
  const { rows } = await ctx.records.list('lease', { filter: { status: 'draft' } });
  for (const l of rows) if (l.first_day && l.first_day <= ctx.today) await ctx.records.transition('lease', l.id, 'start');
}
```

- The step starts from the same states and asks the same `if` and `require`; `set`, `hook`, `notify` and emails come along,
  and the history names it. Values it requires go with it: `transition('lease', id, 'end', { why: 'time' })`.
- `roles`, `approvals` and `not_by` are for people: code is not asked. In a hook the history names the person whose
  save started it, in a job nobody.
- One step that is refused takes the whole job back for that organisation. `jobs run <dir> <job> --dry-run` shows the steps first.
- A hook of `before_save` or of a transition runs before its record is written, so the next step of the same record
  belongs in `after_save`. Hooks that run one another without end are stopped (one record 50 times, or 1000 records in a row), and nothing is saved.

A hook asks the platform, not the machine: the time is `ctx.now` (a `Date`) and `ctx.today`, records come from `ctx.records`. So
the same input gives the same result in a test and on every server. `specdesk check` refuses `Date.now()`, `new Date()` without an
argument, `Math.random()`, `fetch`, `process.env` and modules such as `node:fs` in `hooks/` (HK003). What another program knows is
sent by a webhook or asked by a job in `hooks/_jobs.ts`, where only the clock and chance are refused. A line that has to do it all the
same says why, on the line or before it, and `check --json` lists it:

```ts
const started = performance.now(); // allow HK003: measures only this function
```

A question to several objects at once, or one call that writes many records, can be an address of the app itself: see
[routes of your own](routes.md).

## Languages

`languages: [en, tr]` in app.yaml names the languages of the app, the first is the one a plain text is in. A text in
several is a map: `label: { en: Order, tr: Sipariş }`. The screens themselves speak English and Turkish.

```bash
specdesk i18n export my-app --lang tr --missing --out tr.csv
specdesk i18n import my-app tr.csv --lang tr
```

- The file has a line for each text: labels, titles, headings, messages, and the **names the app makes itself** where a label is
  left out, as `purchase_order` becomes "Purchase Order". On import those get a label in both languages.
- `check` warns about a text that lacks a language (IN001), and in one line for each language how many names have no label (IN002).
- Titles of notices are among them: `title: { en: '{name} is {status}', tr: '{name}: {status}' }`. Everybody reads a notice in the
  language they have chosen, old ones too, and so does its email. A field in braces reads as on the screen: the label of an
  option, an amount with its currency, a date, the title of a linked record. What the reader may not open stays empty.
  `{customer}` is the title of the linked record and `{customer.city}` one of its fields, over one link.
- `subject` and `text` of the [emails an object sends](email.md#emails-that-go-by-themselves) are among them too.
- Of a table the history says which rows came, went and changed, and their values before and after: `[2, 2, [{ n: 2, was: { qty: 1 },
  is: { qty: 3 } }]]` in the API. A row is known by its `id`, else by what it says, else by its place. The first link or text of a changed row is on
  both sides, the same: it says which row it is. An empty list means another
  order only. Up to 50 rows and about 20,000 characters are kept; `{ more: 70 }` stands for the rest. Changes made before 0.3.0 say
  the numbers of rows only.
- The history of a record says a step or an option that has gone from the app by the last label it had, in the language of who
  reads. What went before version 0.3.0 is said by its name.
- `role_labels: { front_desk: { en: Front desk, tr: Banko } }` in app.yaml says what people read for a role, on the People screen,
  in refusals and in approvals. Without one it is the name in words, "Front desk". They are among the texts too.
- Who chose a language is refused in it: by the screens, by a hook with a text for each, and by the API, whose errors have a `text` for
  people beside the `message`. A program that calls it for somebody else sends `Accept-Language`.
- `check` also names what a hook says in one of the languages only: `ctx.fail` and `ctx.notify` take `{ en: '...', tr: '...' }`.
- Not in it: the texts of packages. An option that is a number or a currency needs no label.

## Time zone

```yaml
# app.yaml
timezone: Europe/Istanbul
```

Without it an app lives in UTC, where a day in Istanbul starts at 03:00. With it, these follow
the clock of that place, summer time included:

- `default: today`, `today()`, `hours_between` on dates, `$today` in filters and rules, dates in
  record names (`{YYYY}`), `ctx.today` in hooks and jobs;
- days, weeks and months of reports and dashboards, and which day an assignment is overdue;
- the `cron` of jobs, reminders and report emails. On the night the clock goes back a job runs
  once; when its hour is left out, it runs after the jump; an hourly job runs every hour;
- date and time inputs, filters, calendars, boards and public forms: a person in New York types and
  reads the hours of Istanbul too, and the city stands beside the input;
- hours in lists, prints and CSV exports (`2026-12-24T01:30:00+03:00`, which an import reads).

The database, the API and webhooks keep times in UTC, so the zone can change later without
touching data; dates already written stay as they are. Scheduled backups (`BACKUP_SCHEDULE`) are
in UTC, as they belong to the server.

## Currencies

An app has one `currency`. When records come in others, list them and name the object that holds
their rates:

```yaml
# app.yaml
currency: TRY
currencies: [EUR, USD]
rates: exchange_rate
```

```yaml
# objects/exchange_rate.yaml
object: exchange_rate
fields:
  currency: { type: select, required: true, options: [EUR, USD] }
  date: { type: date, required: true }
  rate: { type: decimal, required: true, gt: 0 } # 1 EUR is this many TRY
permissions: { accountant: all }
```

```yaml
# objects/offer.yaml
object: offer
currency: { field: currency, date: offer_date }
fields:
  offer_date: { type: date, default: today }
  currency: { type: select, options: [TRY, EUR, USD], default: TRY }
  total: money
  credit_limit: { type: money, currency: app } # stays in TRY
```

- Forms, lists, prints and the text form show each amount in the currency of its record, child rows
  in that of their parent. A record without a currency is in the app's. For who may not read the
  currency field the number has no sign.
- Reports, tiles, charts and `_aggregate` convert to the app's currency and say so. The rate is that
  of the day in `date` (without it, the day the record was made) or the last one before; each amount
  is rounded to cents first, as by hand. Of two rates for one day the later typed one counts.
- A missing rate stops the sum with `DA016`: which currency, which day, which record.
- People type the rates or import them as CSV; nothing is fetched from outside.
- Filters and sorting compare the numbers as they stand. A `fetch` between amounts that may be in
  different currencies is refused by `check` (`SD050`), unless the currency is fetched from the same
  record. A board column that mixes currencies shows its sum in the app's.
- Sample data (`render`, `serve --demo`, the studio preview) makes a rate for every month of the last
  two years. `examples/quotes` is a small app with quotes in three currencies.
- In the studio: the app settings list the currencies and make the object of the rates; the settings
  of an object say which field holds the currency of a record.

## Records that come back

`repeat: true` on an object lets people make a record of it come back: the rent every month, an
inspection every year. The record's form has "Repeat": every 1–99 days, weeks, months or years, the
day of the next one, an end, and the fields to leave empty.

- Just after midnight in the app's time zone a new record is made, a copy as "Copy" makes it: the
  workflow starts again; computed and unique values and files are left out. A date with
  `default: today` is the day of the copy, the other dates move along (due ten days after it, still
  due ten days after it). The 31st is the last day in a shorter month and the 31st again after it.
- It is made with the rights the person who set it has on that day, through the same rules and hooks
  as any record, and they get a notice.
- Each day gives one record, also after a restart or with several servers. Days missed while the
  server was down are made when it is back (60 for one record at a time).
- A copy that is refused (a field became required, the right to create is gone, the record was
  deleted) stays due and is tried again every day. The person gets one notice with the reason.
- "Repeating" above the list, `/<object>/_repeats`, shows what comes back, when, who set it and what
  went wrong, and stops it. What was made stays. `render --text /<object>/_repeats` prints it.
- Over HTTP: `GET`, `PUT` and `DELETE /api/v1/<object>/<id>/_repeat`,
  `GET /api/v1/<object>/_repeats`. An API key may read them, not set them.

## Reminders

`reminders` on an object tell people so many days before or after one of its dates:

```yaml
reminders:
  ends_soon:
    date: ends_on
    before: 30
    where: status=active
    notify:
      - { to: account_manager, title: '{name} ends on {ends_on}' }
      - { to: $creator, title: '{name} ends on {ends_on}' }
  unpaid: { date: due_on, after: 3, where: status=sent, notify: [{ to: accountant, title: '{name} is overdue' }] }
```

- They are sent every morning at 06:10 on the app's clock, in the app and by email where mail is set
  up; each record once per reminder, and again when its date changes. A person named twice hears once.
- `before` speaks up until the day itself, so a contract entered ten days before its end is announced
  at once. `after` and `before: 0` are caught up for a week when the server was down; older dates stay
  quiet, also when the reminder is new.
- Data that came late, such as leases loaded in the middle of a month, leaves days nobody was reminded of. `data import`,
  `db plan`, `db apply` and `jobs run <dir> reminders` count those of the last three months; `specdesk jobs run <dir> reminders
  --since 2026-12-01` shows them, and with `--apply` sends each once, dated emails that are on too;
  `--only lease.overdue` takes one rule.
- `title` is one text, or one for each [language](#languages).
- `to` is a role, a field that links to a user, or `$creator`, as in the `notify` of a transition. Only
  people who may read the record are told, and a field they may not read stays empty in the text.
- `where` limits it to some records with the filters of a row rule. Deleted records and those a
  corrected one replaced are left out.
- [Try a day](#trying-another-day) with `specdesk jobs run <dir> reminders --at 2026-10-05`.

The studio has them under "Reminders" of an object.

## Correcting a closed record

`amend` under a workflow lets people replace a record that went on, an approved order with a wrong
price, by a corrected one:

```yaml
workflow:
  field: status
  final: [received, cancelled]
  amend: { from: [approved, sent, received], roles: [buyer] }
```

`from` lists the states a record is corrected in (default: the final ones; never the first one, such
a record is still open). `roles` need `create`; the default is every role that may create and update.

- "Correct" on the record makes a copy in the first state, named after it: PO-2027-00012-1, the next
  one PO-2027-00012-2. It takes over what people and hooks wrote, unique values and hidden fields
  too; what transitions set (who approved it) and files stay with the old record.
- Each record links to the other one: `amends` on the new, `replaced_by` on the old. A replaced
  record can be read, not changed, moved on or deleted (`DA018`), and lists show it as "Replaced".
  Records that linked to it still do.
- Reports, tiles, charts, boards and calendars leave replaced records out, unless a filter names
  `replaced_by`: `replaced_by[null]=false` counts what was corrected.
- A list shows a replaced record as Replaced, and an export has a column **Replaced by** (`replaced_by`): leave its rows out before you add up.
  Lists, related records and their counts leave out the parts of replaced records, except under that record itself. Programs and
  `data export` say `_current=true` for only what counts, of the record and of its parts; where nothing is ever replaced that is refused.
- Of two people who correct it at the same time, the second is sent to the record of the first.
- Deleting the corrected record brings the old one back into force.
- Hooks run for the new record as for any other and see `doc.amends`. What they did for the old one
  outside the app (a mail, a call to another system) is not undone.
- Over HTTP: `POST /api/v1/<object>/<id>/_amend` with `version` and optional `values`. An agent
  proposes it (`operation: amend`), a person approves it.

## Deleted records

A deleted record leaves every list, report and search but stays in the database with its files.
Who may delete an object's records can list what was deleted (`GET /api/v1/<object>/_deleted`,
filters as in any list) and bring a record back (`POST /api/v1/<object>/<id>/_restore`) with its
rows, files, comments and history. A restore is refused, naming every reason at once, when a
unique value was taken since (DV023) or a record it links to was deleted after it (DV024). An
`after_restore` hook can undo what `after_delete` did, or refuse with `ctx.fail`.

People never see these codes: screens say every refusal in plain words, in English or Turkish, with the labels
of your app. `ctx.fail('due', 'LN001', { en: '...', tr: '...' })` takes
a text for each language, and the person gets theirs. What a hook says is shown as it is written, without its code, so write it for the
people who use the app.

On screen, the notice after a delete has "Undo", for one record or a selection. "Deleted" above a
list opens `/<object>/_deleted`: what was deleted, by whom and when, with "Restore"; a clash is
shown in words. `render --text /<object>/_deleted` prints it.

By default deleted records stay for ever. `keep_deleted: 90` in app.yaml removes them for good
after 90 days, once a day at 02:40: the record, its files, comments, assignments and
proposals. The audit log keeps who did what and when, without the values. A deleted record that
another record still links to stays until that link is gone. Records that must not be kept for ever,
deleted or not: [`keep`](people.md#keeping-times).

## Agents

`specdesk guide` prints a short guide for AI agents, and `specdesk mcp <app>` serves the
app's data and spec editing as MCP tools. Agents use the same loop as people:
change a file, `specdesk check`, `specdesk render --text`, repeat.
