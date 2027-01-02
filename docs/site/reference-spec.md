# Reference: spec language

<!-- Generated from specdesk schema by packages/cli/src/reference.ts; do not edit. -->

The whole spec language on one page, as `specdesk schema` and `specdesk schema views|workflow|signals|routes` print it. See [concepts](concepts.md) for an introduction.

## Objects and fields

```text
specdesk spec v0 (* = required)
layout: <app>/app.yaml, <app>/objects/<object>.yaml (file name = object name)
app.yaml: app*, label, description, roles, role_labels, use, currency: EUR, currencies, rates, timezone, paper, languages, company, theme, offline, keep_deleted, jobs, webhooks, forms, signals, routes, servers
app.yaml role_labels: {<role>: {en, tr}}: what people read for a role
app.yaml timezone: <IANA name, e.g. Asia/Tokyo> (days, hours, cron; default UTC); paper: Letter (default A4)
app.yaml currencies: [EUR, USD], rates: <object with currency (select), date, rate (decimal, EUR for 1 USD)>; object currency: {field: <select>, date: <date>}: its money is in that currency, sums convert (money currency: app = not)
app.yaml keep_deleted: <days; default never>
object repeat: true: people set a rhythm (days to years) on a record and copies come by themselves
object checks: {<name>: {must: ends_at >= starts_at, message: "It ends before it starts", field: <where it stands, default the first>}}: rules between fields; asked when a value of it changes, empty ones pass; no hook; or {none: loan, where: "customer={customer}&status=lent&due[lt]=$today", on: [<transition>], message}: no other record may meet it
text pattern: '[A-Z]{2}-\d{4}' (the whole text), pattern_message*: 'Like AB-1234'; no hook
object unique: [[room, starts_at]]: together only once; one field alone: unique: true at the field
object reminders: {<name>: {date: <date field>, before|after: <days>, where: status=active, notify: [{to: role | user link field | $creator, title: "{name} ends on {ends_on}"}]}}: sent once; no job needed
object emails: {<name>: {on: create|<transition> (or date: <date field>, before|after: <days>), where, to: <text field | link.field>, lang: <field: en|tr>, subject, text: "Dear {name}", print: <print view>}}: to people outside, once an admin turns it on; read one: render /<object>/@1/email/<name>
object keep: {after: <date field>, for: 10 years, then: erase|delete, where: status=closed}: an admin turns it on
the organisation using the app (name, address, tax_no, phone, email, website, logo): admins keep it at /admin/organisation; no object for it, prints have it as {company.name}
app.yaml forms (no account needed): {<name>: {object*, role* (own one, create only), fields*: [..], required, set: {<field>: value}, labels: {<field>: text}, label, intro, thanks, offer: {<link asked>: {where: "status=open&left[gt]=0", show*: [<its fields, or course.name>]}} = a public list to pick from}}; no tables, unique
app.yaml theme: {accent: preset|#rrggbb, neutral: gray|slate|stone|zinc, radius: none|small|medium|large, density: compact, sidebar: light, font: system|inter|serif|mono, logo, logo_dark, icon}; offline: true|{days} (opened records without network)
object file: object*, label, description, icon, naming, title_field, renamed_from, currency, fields*, permissions, hooks, workflow, comments, repeat, checks, unique, reminders, emails, keep, search
fields: map of <name>: <type> | {type: <type>, ...keys}
field keys (all types): type, label, description, required, readonly, hidden, unique, index, computed, fetch, live, refetch, renamed_from, widget, personal, copy, read, write
type-specific keys:
  text: default, max_length, pattern, pattern_message, format, code, sample
  longtext: default, sample
  int: default, min, max, gt, lt, sample
  decimal: default, min, max, gt, lt, precision, scale, format, sample
  money: default, min, max, gt, lt, sample
  bool: default
  date: default
  datetime: default
  select: default, options*
  multiselect: default, options*
  link: to*, filter, belongs
  table: fields*
  attachment: accept, max_size, multiple
table: fields = map of child fields (no nested table, unique or index); (multi)select options: [a, b] or [{value, label, tone}], in sort order; tone (color): neutral|accent|success|warning|danger, default by meaning
defaults: date today|YYYY-MM-DD; datetime now|YYYY-MM-DDTHH:MM:SSZ; "= lent_on + 14" (an expression): worked out while nobody types another, follows its fields
computed: expr: + - * / = != < > and or not, sum|min|max|avg(t.f), count(t), round(x,n), ceil(x), floor(x), coalesce, if(c,a,b), today(), hours_between(a,b), add_minutes(t,n), add_months(d,n), weekday(d) (1 = Monday), month(d), year(d); dates: due + 14, today() - due (days)
text format: email|phone|url; code: qr|code128 (drawn on forms, prints); title_field: a record's name in links; search: [fields] for q=
label: text | {en: Text, tr: Metin}; omitted -> humanized name; icon: users, ticket, chart, ... ; sample: [values] for demo data; personal: true = about a person
naming: tokens {YYYY} {YY} {MM} {DD} {####} {<field>}, e.g. "PO-{YYYY}-{####}"
permissions: <role>: all | [read, create, update, delete] | {ops, only: own, where: <filter>} (own: rows they created; where also over links, rows: tour.staff.user=$user; both hide the other rows); roles from app.yaml if declared; a field's read, write: [roles] limit it further
links: to: <object> or user (tenant users); filter: <query on target> limits picks, v: also {<field of this record>}; copy: false = not in a copy; belongs: true = a part of that record, locked and deleted with it; fetch: <link>.<field> (or <link>.<link>.<field>) fills an empty value on save and stays (a price), refetch: true = taken again with another link; with live: true nobody types it and it follows the source at once (a name): no hook
count: <object> (int) or sum: <object>.<field> (int, decimal, money), where: <filter>, via: <its link, if several>: of the records that link here; left: {type: int, computed: seats - taken, min: 0} then refuses the save or transition that is one too many, also of two at once: no hook
format: percent (decimal): 0.05 in formulas, limits and API, 5% for people
views (views/*.yaml), workflow (states of a select), signals (live values), routes (own API calls): schema <topic>
hooks: {before_save|after_save|before_delete|after_delete|after_restore: name}: name in hooks/<object>.ts; ctx API: schema hooks
query: f=v (or link.f=v) | f[ne|gt|gte|lt|lte]=v | f[in]=a,b | multiselect f[has]=a,b (any) | f[like]=x (no case, * wildcard) | f[null]=true|false; v: also $user, $now-4h, $today+7d (h|d|w), $month, $month+1 (first day, of the next; week|month|quarter|year); q=words; sort=-a,b; limit<=500; offset
names: [a-z][a-z0-9_]*, max 63; renamed_from: <old name> (object or field) renames data
reserved field names: id, tenant_id, created_at, updated_at, created_by, updated_by, deleted_at, version, parent_id, idx, record_name; objects: user, tenant, prefix sd_
```

## Views

```text
views/<object>.yaml: object, views: {<name>: {type: <type>, label?, ...}}; names list/form replace the defaults; others: /<object>/views/<name>
  list: label, roles, columns, sort, filter, page_size, group_by, marks, edit, totals, strip, cards
  form: label, roles, layout, rules, related, code
  kanban: label, roles, group_by*, color_by, card, filter, limits
  calendar: label, roles, date_field*, end_field, group_by, color_by, show, filter
  master_detail: label, roles, columns, sort, filter
  tree: label, roles, parent*, columns, sort, filter
  gantt: label, roles, start*, end*, group_by, color_by, filter
  report: label, roles, filter, group_by, columns, measures, sort, totals, footer, sign, chart, steps, x, y
  print: label, roles, title, header, sections, tables, totals, footer, code, draft, paper, sheet, send
  columns, card, show, print fields, form layout fields (shown only), report and chart groups, {..} in emails: a field, or one over links: session.course.name (max 2 links, filters too; sort 0)
  list group_by: a field, also over links, dates by unit, - last first: -starts_at:month; counted headings
  list marks: {<number column>: {danger|warning|success: '>1000', bar: true}}; edit: true: type in cells; totals: [<number column>]; strip: <select field>: counts; cards: {title, status, number, fill: {value, of}, picture: <attachment, also machine.photo>, show: [..]}: opens as cards
  form layout: [{section|tab: label, columns: 1|2|3, fields: [..]}]; rules: {<field>: {show_if|require_if: <filter>}}
  form related: [{object, link_field, match: <link field here: same target>, columns, sort}]
  kanban group_by, color_by: select field; date_field/end_field, gantt start/end: date|datetime; gantt and calendar group_by (columns of a day): select|link; tree parent: link to its own object
  print sections: [{label, fields: [..]}]; tables: {<table field>: [columns]}; at /<object>/<id>/print/<view>; footer: text with {company.name} (tax_no, address, phone, email, website); send: {to: supplier.email, subject, text}: a person emails its PDF; print, form code: qr (its address)|code128 (its number); draft: [states] | {states, where: <filter>} (either): DRAFT across every page; labels (mm): paper: {width, height}, or sheet: {columns, rows, margin: 13|[13, 7], gap}
  report group_by: [<field> | <date>:<unit, weekday, hour> | a|-b] (max 3; a|-b: per side); columns: <one group: across>; measures: [<measure>[ where|minus <filter>] | share where <filter>[ of <filter>] (%) | {measure, label, running, before, marks: {danger: '>1000', bar: true, below_peers|above_peers: 20%} (peers: the median), watch: {to: role, for: 2h, back: 5}} (running, before: group date:month|quarter; this year unless filtered)]; table.field: child rows; sort: group|measure; on paper: footer: text, sign: [<label>, ..] (lines to sign)
views/_app.yaml: menu: [{group?: label, roles?, items: [<object> | <object>/<view> | page:<name>]}]; hidden: [<object>]; pages: {<name>: {type: dashboard|page|component, label, icon, roles, columns: 1..4 (4), header: {subtitle, cover|band, actions: [{label, to}]}, filters, blocks: [..] | component: {..}, window: true}} at /p/<name>; home is the start screen
  filters: {<name>: {on: {<object>: <field>}, label, default}}: for all blocks, by field: date = period (default this_quarter), select|bool = option, link (id = the object itself) = record, text = its values; also over links
  blocks: one kind key, settings inside: - kpi: {object, measure, label, span, span_md (of 2), card: false}. Kinds: text: label | kpi: {object, measure, filter, date+period, better: up|down, running, before} | chart: {object, chart: bar|hbar|line|donut|heat|funnel|scatter (hbar: by size, limit; heat: group × stack, dates in stack as created_at:hour; funnel: how many reached each state, steps: [states]; scatter: x, y number fields; both no group, reports too), group: field, by: unit if a date, or weekday|hour, stack|beside: second field (count|sum), measure, marks (of bars, as in a report), running (adds up from 1 January), before: year; both: line by month|quarter} | kpi|chart with signal: live values (schema signals) | list: {object, view, filter, sort, limit} | links: [{label, to}]
  timeline: {object, date, fields, filter, limit} | progress: {object, measure, filter, goal: number|measure, goal_filter} | compare: {object, measure, date, period, group, better} (period before too) | activity: {object, limit} | status: {object, field, filter}: per value | attention: {from: [{object, where, why, tone: warning|danger, sort, show} | {object, report: <one with watch>} | {object, approvals: true}], limit}: what needs somebody
  image: {src: assets/x.png | object+field, filter, alt, fit, height, to} | gallery: {images: [{src, alt, to}] | object+field, filter, limit}
  record: {object, id | filter+sort+mine: true, fields, history: N} | {object, form: true, fields}
  component: {name, props}: components/<name>.ts(x), by `scaffold component` (ctx.href, Link, useRecords, useActions, <Steps>); field key widget: <name> (to edit: `export const edits`)
  section: {label, description, columns, collapsible|collapsed, card, blocks} | tabs: [{label, blocks}]; top level
  measure: count | sum|avg|min|max:<number field>; period/by: day|week|month|quarter|year; filter/sort: query
query: f=v&link.f=v&f[ne|gt|gte|lt|lte|in|like|null|has]=v; v also $user, $now-4h, $today+7d, $month, $month+1 (first day); sort=-a,b; in full: specdesk schema
```

## Workflows

```text
object key workflow: field*, initial, final, locked, transitions*, amend
  field: a select with readonly: true; its options are the states
  initial: default = field default, else first option; final: default = states with no way out
  transitions: {<name>: {from*, to*, label, roles, if, require, set, hook, notify, send, approvals, not_by}}
  from: state | [states]; roles: default = roles with update permission
  amend: {from: states (default final), roles}: a corrected copy replaces a closed record, which runs no save hook then and leaves the reports
  locked: [states]: nobody changes or deletes a record there (no hook needed); transitions, corrections and comments go on
  if: boolean expression; require: [fields] (table: a row); set: {field: expression}
  approvals: 2 | each (one of every role) | {need: 2, if: total > 50000}: runs once so many people ran it, no hook or counter field; a change to the record takes their approvals back; only these wait in My work, so 1 for one person
  not_by: [created_by | <link field to user> | <transition>]: these people, and who stands in for them, may not run it (two pairs of eyes; no hook)
  expressions: as computed, plus $user (acting user id) and now()
  notify: [{to: role | user link field | $creator, title: "text {field}" | {en, tr}}]; the actor is skipped
  send: <print view with send>: then opens its email, filled in, for a person to send; by itself: object emails {on: <transition>}
  no hook for a rule between fields: object key checks: {<name>: {must: "status != 'open' or room != null", message, field}}, asked by transitions too
  no hook for a total or a limit over other records (seats, stock, budget): count or sum with min, see schema without a topic
  hook: export function name(ctx, doc, prev) in hooks/<object>.ts, runs inside the transition
run: POST /api/v1/<object>/<id>/_transition/<name> {version}; GET .../_transitions lists them with blockers; .../_amend {version, values?}
app.yaml jobs: {<name>: {cron: "m h dom mon dow", hook}}: export async function hook(ctx) in hooks/_jobs.ts, once per tenant
example: approve: {from: pending, to: approved, roles: [approver], if: total > 0, set: {approved_by: $user, approved_at: now()}}
```

## Signals

```text
app.yaml signals: {<name>: {...}}: values that come from outside and change often (sensors, queues); no table: only the newest value of each key, while the server runs. What must be kept is a field
  keys: type*, label, description, unit, decimals, options, of, read, write, stale_after, every, alerts, sample
  type: int|decimal|bool|select|text (text: at most 200 characters); unit: for int, decimal; decimals: 1: places shown; options: as on a field
  of: <object>: each key is a record of it, seen by those who may read that record; without it the key is a short text of your choice
  read, write*: [roles]; read: with of by default every role that may read it, else needed; a source gets its own role, with of one that may read it
  every: at most one value per key in that time (default 1s, 250ms to 1h); stale_after: older ones show as stale (default 1m or 3 × every); times: 500ms, 2s, 5m, 1h
  alerts: [{when: '>80', for: 1m (default), back: 5 (over at 75), to: <role or user field of the record>}, {silent: 5m, to}]: a notice when it begins and when it is over. In when and marks '>max_heat' is a number field of the record; when: stopped of a select, true or false of a bool
  sample: [values] shown without a database and in a demo, never by a real server
send: POST /api/v1/_signals {values: [{signal, key, value, at?}]} (up to 1000); newest: GET /api/v1/_signals?signal=a,b
on a page: kpi: {signal: temperature, filter: name=Press 1, marks: {warning: ">70", danger: ">80"}} (first record of `of`; or key: <text>); chart: {signal, chart: bar | hbar (lying), many, marks: {above_peers: 20%} too; line, one}
example: signals: {temperature: {type: decimal, unit: °C, of: machine, write: [sensor], every: 5s, sample: [21.5, 22]}}
```

## Routes

```text
app.yaml routes: {<name>: {...}}: an address of its own, /api/v1/_app/<name>, for what the routes of the objects cannot say; read those first: list filters, _aggregate (sums, groups), _reports, _transition, saves with _parts
  keys: method*, roles*, description, takes, gives, many, hook, ask, timeout
app.yaml servers: {<name>: {...}}: what an ask may reach; keys: url*, headers, timeout; secrets are ${NAME} of the environment
  method: get reads (values in the address; writes are refused, so agents may call it) | post may write (values in a JSON body), all or nothing
  takes, gives: fields {<name>: {type, label, description, required, max_length, pattern, format, min, max, gt, lt, precision, scale, options, to}}, in takes default too; types: text|longtext|int|decimal|money|bool|date|datetime|select|multiselect|link; many: true: a list of gives (at most 5000)
function in hooks/_routes.ts: export async function <name>(ctx: RouteContext<Objects>, takes: Routes['<name>']['takes']): Promise<Routes['<name>']['gives']>, types from ./_types.d.ts (specdesk types <dir>); what is not a route there has no export
  takes: checked, a value that was not given is null, links are records the caller may read; gives: exactly the named fields, anything else is an error
  ctx: tenantId, userId, roles, now, today, addDays .. as in a hook; ctx.records has the rights of the caller (so no readonly fields), ctx.fullAccess all rights; calls: schema hooks
  ctx.fail(<field of takes> | null, 'XX001', message | {en, tr}); ctx.notify(to, title, {object, id}?)
ask: <function>: runs first, outside the transaction: export async function <ask>(ctx: AskContext<Objects>, takes); what it returns is the third parameter of the route; its ctx only reads, and asks: ctx.ask('<server>', {path, query, method, body}) gives the JSON of a 2xx
  no such answer throws {reason: late|gone|status|wrong|setup, status, answer}: 502 AP502 unless caught; try: specdesk route --answers <file>
the platform does sign-in, roles, tenant, limits, the transaction, errors and the OpenAPI entry
try: specdesk route <dir> <name> --values '{..}' --as <role>; component: export const calls = ['<name>'], useRoute (get), useCall (post)
example: routes: {free_rooms: {method: get, roles: [clerk], takes: {day: {type: date, default: today}}, gives: {room: {type: link, to: room, required: true}, name: text}, many: true}}
```
