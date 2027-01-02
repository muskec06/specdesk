# Pages and layout

Dashboards and pages are defined in `views/_app.yaml` under `pages:` and open at
`/p/<name>`. A page has a header and blocks laid out on a grid.

```yaml
pages:
  overview:
    type: dashboard
    label: { en: Overview, tr: Genel bakış }
    columns: 3 # 1..4 on wide screens (default 4)
    header:
      subtitle: Orders, requests and suppliers at a glance
      band: true # accent-colored band; or cover: assets/cover.jpg
      actions:
        - { label: New order, to: /purchase_order/new } # /new is a primary button
        - { label: Order schedule, to: /purchase_order/views/schedule }
    blocks:
      - kpi: { object: purchase_order, measure: count, label: Orders }
      - section:
          label: Trends
          description: Purchase orders by status and by month
          blocks:
            - chart: { object: purchase_order, chart: line, group: order_date, by: month, span: 2 }
            - chart: { object: purchase_order, chart: donut, group: status, span: 1 }
      - tabs:
          - label: Open orders
            blocks: [{ list: { object: purchase_order, filter: "status[ne]=cancelled", span: 3 } }]
          - label: Suppliers
            blocks: [{ list: { object: supplier, span: 3 } }]
```

## Pages for some roles

`roles` on a page or on a menu group names who gets to see it; without it everyone does:

```yaml
menu:
  - items: [task]
  - { group: Office, roles: [manager], items: [invoice, page:stats] }
pages:
  stats:
    type: dashboard
    roles: [manager]
    blocks: [{ kpi: { object: invoice, measure: count } }]
```

For other roles the page, its menu entry and the links to it are gone, and so are the group's
objects from the menu. This tidies the app; it protects nothing: records are guarded by the
`permissions` of their object. `check` warns (VW017) about a page nobody finds.

A view takes `roles` too: a report, a board, a print, a second list.

```yaml
weights: { type: report, group_by: [cellar], measures: ['avg:weight'], roles: [master] }
```

For others it is in no menu, tab or link, and its address, its Excel file and its PDF say that there is no such view. It hides
no data either: who may read the records gets the same numbers from the list and the API. What nobody else may know needs
`read` on the field. The `list` and the `form` of an object are for everybody who reads it (VW004), and without a print of
their own people get the plain one the app makes. A `watch` tells only roles that may open its report (VW020).

See a screen as a role with **View as** in the studio or `render --text --as <role>`.

## Grid

- `columns` sets the number of columns on wide screens. Tablets use 2 columns and phones
  stack every block in one column.
- `span` on a kpi, chart or list block is how many columns it takes. The default is 1 for
  a kpi and 2 for the others, capped at the column count. `span_md` (1 or 2) sets the
  tablet width; it defaults to `span`, capped at 2.
- Blocks flow left to right and wrap when the next one does not fit.
- Text and link blocks always take the full width.
- A list block shows `limit` records (default 5) with the columns of its `view`; `filter` and
  `sort` on the block replace those of the view, e.g. `sort: -priority,due_at`.
- A kpi with `date` and `period` shows the current period, the change since the previous one and
  small bars for the last eight. The change is gray unless the app says which way is good:
  `better: up` (more is good) or `better: down`, e.g. for overdue tickets. `compare` takes it too.
- Kpi and progress blocks without a `span` share a row they would not fill: two of them on four
  columns take half each.
- A page that opens with a text block starting with a `# heading` shows that instead of its name.
- `card: false` drops the frame around a kpi, chart or list block.

## Filters

One choice at the top of a page that holds for all its blocks:

```yaml
overview:
  type: dashboard
  filters:
    period:
      label: Period
      on: { purchase_order: order_date, purchase_request: request_date }
      default: this_quarter # may be left out: all
    supplier:
      on: { purchase_order: supplier, supplier: id } # id: the object itself
    status:
      on: { purchase_order: status }
    country:
      on: { purchase_order: supplier.country, supplier: country } # over a link; a text: the values there are
  blocks: [...]
```

- `on` names the field each object is asked by. The fields say what kind of choice it is: dates make a **period**, a
  select or yes/no field an **option**, a link a **record**, a text one of the **values** its records have. All fields of one filter must be alike: the same options,
  links to the same object.
- A field may stand behind one link or two: `call: lift.city` narrows the calls to those whose lift is in that city. A
  linked record the reader may not see counts as none, so for them its calls belong to no city.
- A text offers the values the reader finds in the records of all its objects, in order, at most 50: with more, the most
  frequent ones, and the last line of the choice says so. Any other value works in the address. Upper and lower case differ.
- Periods: `today`, `yesterday`, `this_week`, `last_week`, and the same with `month`, `quarter` and `year`; or two days,
  both included: `2026-01-01..2026-03-31`, at most 50 years.
- The choice is added to a block's own `filter`, in sections and tabs too. The lists that blocks open have it as well.
- A kpi or compare that counts by the date of the filter shows the chosen period instead of its own and compares it with
  the one before; between two days, with as many days before them. Name such a tile without its period: "Orders", not
  "Orders this month".
- A block over an object that is not in `on` says "Not filtered by …" while something is chosen. So do `activity`, a
  `record` by id and live values that are of no record. The data of a component block follows.
- The choice stands in the address, so a page can be sent and saved with it: `/p/overview?period=last_month`. An empty
  value (`?period=`) means all where there is a default.
- A role is not offered a filter over fields or objects it cannot read.
- `check` reports a filter that no block follows and fields that do not go together (VW018).

## Data blocks

Besides `text`, `kpi`, `chart`, `list` and `links`, a page can use six more blocks:

```yaml
- timeline: { object: purchase_order, date: order_date, fields: [supplier, status], limit: 8 }
- progress: { object: purchase_order, measure: count, filter: "status[ne]=draft", goal: count, goal_filter: "status[ne]=cancelled" }
- compare: { object: purchase_order, date: order_date, period: month, group: status }
- status: { object: purchase_order }
- activity: { object: purchase_request, limit: 5 }
- attention:
    from:
      - { object: purchase_order, where: "status=sent&delivery_date[lt]=$today", why: Late, tone: danger, sort: delivery_date, show: [supplier] }
      - { object: stock_move, report: stock_balance }
      - { object: purchase_order, approvals: true }
```

- **timeline** lists records by a date field, newest first, under one heading per day.
  `fields` (up to 3) are shown after each record's title.
- **progress** shows a measure against a goal and the percentage reached. The goal is a
  number (`goal: 2000000`) or another measure of the same object (`goal: count`, filtered by
  `goal_filter`). The bar turns green at 100%, uses the accent color from 50% and the
  warning color below that.
- **compare** puts this period next to the previous one (`period`, default `month`), with
  the change in percent and an arrow (`better: up|down` colors it). With `group` (a select, link or bool field) there is
  one row per group.
- **status** says on one line how many records have each value of a select `field`; without one it takes the field of
  the workflow. A click opens the list with these records. It is as wide as the page unless `span` says otherwise.
- **activity** lists the latest events of the object's records the reader may read: changes,
  transitions, comments and assignments, each linked to its record (see
  [Activity timeline](timeline.md)). `limit` is 1–50 (default 10).
- **attention** says which records need somebody, and why. Each entry of `from` is one of three:
  - `where`: records of `object` that match, with the reason in `why`. `sort` says which come first (default: the
    oldest), `show` names up to three values beside them, `tone` is `warning` (default) or `danger`.
  - `report`: the rows a report with [`watch`](concepts.md#told-at-a-limit) found past their limit, without silenced
    ones. A row about one record leads to it. Only who reads all of the report sees them.
  - `approvals: true`: records that wait for the approval of the reader, as on My work.

  Critical rows come first. Every source has its turn in `limit` (1–50, default 8), so a long one does not hide the
  others, and below the rows the number of all of each opens them. A record with two reasons has two rows. Filters of the
  page do not narrow it.

## Pictures

```yaml
- image: { src: assets/catalog/warehouse.svg, alt: Our warehouse, height: large, span: 3 }
- gallery:
    images:
      - { src: assets/catalog/pieces.svg, alt: Pieces, to: "/item?unit=pcs" }
- gallery: { object: item, field: image, filter: active=true, limit: 6 }
- image: { object: item, field: image, to: /item }
```

- **image** shows one picture: a file under the app's `assets/` folder (`src`: png, jpg,
  svg or webp), or the attachment `field` of the newest `object` record (matching `filter`)
  that has a file. `alt` describes it for screen readers, `to` makes it a link.
- **gallery** shows several pictures: a list of assets (`images`, each with `alt` and `to`),
  or the attachment field of up to `limit` records (default 8). Each record picture links
  to its record and shows its title.
- `fit` is `cover` (fill the box, the default) or `contain` (show the whole picture);
  `height` is `small`, `medium` (default) or `large`.
- The text form prints `alt [file]` per picture, so tests and agents can see them.

## One record

```yaml
- record: { object: purchase_order, sort: -grand_total, fields: [supplier, status, grand_total], history: 3 }
- record: { object: purchase_request, mine: true, filter: status=draft }
- record: { object: supplier, form: true, fields: [supplier_name, email] }
```

- **record** shows one record's `fields` (default: its list columns) with a link to its
  page. It is picked by `id`, or as the first record by `sort` (default `-updated_at`) that
  matches `filter` and, with `mine: true`, was created by the signed-in user.
  `history: N` adds its last N changes.
- With `form: true` the block is a small form that creates a record from `fields` (default:
  the required fields). It shows only to roles that may create the object. Errors appear
  at the fields; after saving, a link opens the new record.

## App components

When no built-in block fits, the app adds its own `component` block (and fields can use a
component as a `widget`). A page may also be one component alone, over the whole page or window:
`type: component`. See [App components](components.md#a-page-that-is-code).

## Sections and tabs

- `section` groups blocks under a title and an optional description. It can set its own
  `columns`. `collapsible: true` lets users fold it, and `collapsed: true` starts it
  folded. `card: true` frames the whole section.
- `tabs` shows one tab's blocks at a time. Every tab's data is loaded with the page, so
  switching tabs is instant.
- Sections and tabs sit at the top level of `blocks:`. They do not nest inside each other.

## Checks

| Code  | Problem                                                       |
| ----- | ------------------------------------------------------------- |
| VW012 | `span` is wider than the columns of the page or section       |
| VW013 | a section, a tabs block or a tab has no blocks                |
| VW014 | a section or tabs block sits inside another section or tab    |
| VW015 | an image or gallery has both or neither of assets and records |
| VW016 | a record block has no way to pick the record, or two          |
| SD010 | an unknown key, e.g. `grid:` instead of `columns:`            |

## This year and the last

`running: true` adds up from 1 January, `before: year` puts the same days a year before beside it. A tile and a line by
month or quarter take them, each alone or both together:

```yaml
- chart:
    { object: order, chart: line, group: order_date, by: month, measure: 'sum:total', running: true, before: year }
- kpi: { object: order, measure: 'sum:total', date: order_date, running: true, before: year, better: up }
```

- They show this year, or the period chosen for the page, so the `filter` does not name the date. What runs up begins
  on 1 January also when only a quarter is shown.
- Records dated later than today are not counted while the period is going on. The line ends at today; that of the year
  before goes on to December.
- The change in percent compares the same days: on 15 August it takes last year up to 15 August, in the clock of the
  app. 29 February counts with the 28th, so 28 February stands beside both days of a leap year.
- `running` needs `count` or `sum:<field>`. A tile without it takes `period` too: `period: month, before: year` is this
  month beside the same days of that month a year before.

## What a bar is made of

`stack` names a second field: each bar, or the area under a line, shows its parts.

```yaml
- chart: { object: order, chart: bar, group: order_date, by: month, stack: category, measure: 'sum:total' }
```

- The field is a text, a select, a yes/no or a link, also one over links (`supplier.country`). The parts of a select
  stand in the order of its options and have their tones; others stand with the largest first, at the bottom.
- There are at most eight parts. With more, the seven largest of the whole chart have a name and **Others** is the rest.
- `measure` is `count` or `sum:<field>`: only these have parts that add up. A donut, `running` and `before` take none.
- What is below zero is not drawn; the total and the table under **Show data** have it.
- Who may not see the field gets the chart without its parts.

The API answers the same with `_aggregate?group=order_date&by=month&_stack=category&sum=total`: a row for each part, the
others together with `rest: true`.

### Side by side, and lying bars

`beside` in place of `stack` puts the parts next to each other, to compare them. It takes `bar` and `hbar` and shows at most
four parts: with more, the three largest and **Others**.

```yaml
- chart: { object: order, chart: bar, group: order_date, by: month, beside: category, measure: 'sum:total' }
- chart: { object: order, chart: hbar, group: supplier, measure: 'sum:total', limit: 10 }
```

`hbar` are lying bars: names stand at the left in full, however long. The largest is first; after the first `limit` (10, at
most 50) **Others** has the count or sum of the rest, as a number without a bar. An average, lowest or highest value has
no such row. The options of a select keep their own order unless `limit` is set, and dates stay in theirs. `stack` and
`beside` work in lying bars too.

In the API, `_top=10` gives the largest groups of the first measure, the rest together with `others: true`.

### Bars that stand out

`marks` of a `bar` or `hbar` chart color a bar and put a sign before its number, with the limits of
[reports](concepts.md#marks-what-is-out-of-line):

```yaml
- chart: { object: weighing, chart: hbar, group: cellar, measure: 'avg:loss', marks: { above_peers: 20%, danger: '>9' } }
- chart: { signal: temperature, chart: bar, marks: { above_peers: 20% } }
```

- `above_peers` and `below_peers` compare each bar with the median of all of them, also of those the chart does not show.
  A line below says what it is. Fewer than five, or more than 200, are not compared, and the line says that.
- Of a [signal](signals.md) the bars on the page are compared as they are now; a value that is old is neither marked nor
  counted.
- Not with `stack` or `beside`, whose colors mean the parts.

## Heat maps

`chart: heat` shows two groups at once: `group` in rows, `stack` in columns, and the more there is in a cell, the more of
the app's accent it has. Peaks and gaps stand out that no row of bars shows.

```yaml
- chart: { object: ticket, chart: heat, group: created_at, by: weekday, stack: 'created_at:hour', label: When tickets come in }
- chart: { object: ticket, chart: heat, group: category, stack: 'created_at:month', measure: 'avg:resolve_hours' }
```

- Both groups are a choice, a link, yes or no, a text, a whole number, or a date with a unit; a date in `stack` has its unit
  after a colon. `weekday` and `hour` are parts of a date that come again, on the clock of the app, Monday first. All seven
  days and 24 hours are there, also the quiet ones. They work in bars and lines too: `group: created_at, by: weekday`.
- `measure` is any: `count`, `sum`, `avg`, `min`, `max`. Counts and sums begin at zero, the others at their lowest value.
- A cell without records is an empty frame; a cell whose value is 0 has the first shade.
- The number stands in the cell when it fits, else it shows under the pointer. **Show data** has all of them as a table.
- There are at most 31 rows and 31 columns: the largest names, the newest dates. A line says how many are left out.
- A click on a cell opens the list of its records; on a phone the first touch says what it has and the second opens it.
  With the keyboard the numbers under **Show data** are the links. A cell chooses nothing on its page; the filters of the page
  work as always. Groups over links (`machine.type`, `machine.site.city`) lead to their records too.

A report draws one with `chart: heat` and exactly two groups: `group_by: ['created_at:weekday', 'created_at:hour']` and, to
have the second one across the table too, `columns: 'created_at:hour'`.

In the API, `_across=created_at:hour` beside `group=created_at&by=weekday` gives a row for each pair, with both `keys`.

## Funnels

`chart: funnel` shows how many records got to each state of the object's workflow, and which share of the step before that is.

```yaml
- chart: { object: quote, chart: funnel, label: From draft to won }
- chart: { object: deal, chart: funnel, steps: [lead, offer, won], filter: 'created_at[gte]=$today-365d' }
```

- It is counted from the history: a record that is won now was a draft once, and counts in both. It counts once in a state,
  however often it was there.
- The steps are the states in the order of the field, without those that end badly (tone `danger`, such as lost or
  cancelled). `steps` names them yourself.
- A record that skipped a state does not count there, so a step can have more than 100% of the one before.
- `filter` chooses the records by what they are now. Records that came without a history, as from an old system, count in
  the state they are in.
- Under a step stand the records that got to none of the later ones, in two parts: those **still open**, whose state now is
  not `final`, and those that **ended otherwise**, such as lost ones. A record that went back stays with the furthest step it
  got to.
- A step, and each of the two parts, opens the list of exactly these records.
- There is no `group` or `measure`: it always counts records, only those the reader may see.
- A report draws one too: [below](#funnels-and-dots-in-a-report).

## Two numbers of each record

`chart: scatter` has a dot for each record: `x` across, `y` upwards. It shows whether two numbers go together, and which
record is far from all others.

```yaml
- chart: { object: session, chart: scatter, x: price, y: taken, label: Seats booked by price }
```

- `x` and `y` are number fields of the object. Records without one of them have no dot. Amounts in several currencies are
  converted to the app's.
- The name and both numbers show under the pointer, and a click opens the record. On a phone the first touch says which it is
  and the second opens it. **Show data** has all of them as a table of links.
- At most the newest 1000 records are drawn; a line says when there are more.
- Who may not read one of the two fields does not get the chart, and nobody gets a dot of a record they may not read.

### Funnels and dots in a report

A report view takes `chart: funnel`, with `steps` if you like, and `chart: scatter` with `x` and `y`:

```yaml
funnel: { type: report, label: From draft to won, group_by: [status], totals: true, chart: funnel }
worth: { type: report, label: Price by hours, filter: 'status=won', chart: scatter, x: hours, y: price }
```

Both are of the records behind the report, with its filter and that of the reader, and go by nothing in `group_by`: beside a
funnel the table may say where the records are now. In the Excel file their numbers are on a second sheet, and an email has
the steps under the table. They count records, so a filter on child rows (`lines.item=…`) does not go with them.

In the API, `_reached=<field of the workflow>` counts the records that were ever in each state, with `_steps=lead,offer,won`
also those that got no further along these (first the open ones, then the ended), and `_points=<x>,<y>` gives
both numbers of each record; either goes with filters only.

## A click in a chart

A click on a bar, a point or a part of a ring narrows the page to it; a second click takes it back. The chart keeps all its
parts and marks the chosen one. A line above the blocks says what is chosen, opens its records and shows everything again.
With the keyboard, Tab goes to the chart, the arrows from part to part, and Enter chooses. The rows under **Show data**
choose too, where a bar is thinner than a thumb.

A chosen year, quarter or month can be opened: the button below the chart, **Weeks of May 2027**, shows the months of a
year or quarter and the weeks of a month in the same chart, and **Back to the months** goes out again. The other blocks
show that period meanwhile, and a week chosen in it narrows them further. A week at the edge of the month has only its days
in that month. A chart with `running` or `before` keeps its months, and a week opens no further.

There is nothing to write for this. A chart by year, quarter or month can always be chosen from; another one when its
group is something another block can follow:

- blocks over the same object follow by the same field;
- blocks over another object follow where a [filter of the page](#filters) ties the two fields, as `period` above does
  with `order_date` and `request_date`;
- others say "Not filtered by …";
- a group over links (`supplier.country`) is followed by the blocks over the same object, and by others through a filter.

The choice stands in the address, after `_pick`: `/p/overview?_pick=order.status:open`, a month as
`?_pick=order.order_date@month:2026-05-01`, records without a value as `?_pick=order.status`. `render --text` takes the
same and prints under each chart what it takes. The opened period stands beside it, after `_in`:
`?_in=order.order_date@month:2026-05-01`.

## Studio

The studio page editor (**Pages → <page>**) edits the layout too:

- **Page layout** sets the columns, subtitle, band, cover and header actions.
- Links, header actions and pictures are rows. **Add link to…** lists the pages, objects and
  views of the app and a new record of each object; **Another address…** takes a filtered list
  like `/order?status=open`.
- Each kpi, chart and list card has `span`, `span_md` and `card`.
- **Filters of the page** offers the filters the blocks make possible: a period over their dates, a record
  several of them point to, an option, and a text or a field of a linked record when a chart groups by it. Each has a title, a value to start with, and for every
  object the field it is narrowed by, or **does not follow**.
- Fields, views and measures are picked from what the block's object has; a goal is a number or
  a measure.
- A section card shows its settings and the blocks inside it, with its own **Add block**.
- A tabs card lists its tabs. Each tab can be renamed, moved, removed and given blocks, and
  **Add tab** appends a new one.
- Check messages appear on the card they concern, and the preview draws the page
  from the unsaved edits, or shows its text form.

## Text form

`specdesk render --text <app> /p/<page>` prints the header, then one `row:` line per grid
row with each cell's `[span]`, followed by the blocks' content. Sections appear between
`== … ==` lines, and every tab gets its own `=== tab: … ===` heading. A `filters:` line says what is chosen;
choose in the route: `/p/overview?period=last_month&supplier=@1` (`@1`: the first record):

```text
grid: 3 columns
filters: Period: All (?period=) · Supplier: All (?supplier=)
row: [1] Orders in the period · [1] Order value · [1] Requests to approve
row: [3] section Trends
== Trends (3 columns) ==
row: [2] Orders per month · [1] Orders by status
row: [3] tabs
tabs: Waiting for approval | Open orders | Suppliers
=== tab: Waiting for approval ===
```
