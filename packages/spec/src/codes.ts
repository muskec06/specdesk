// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Diagnostic code catalog. Every code has a short title and a one-line default hint.
 * A diagnostic may carry a more specific hint (e.g. "did you mean ...").
 * `explain` is the longer text shown by `specdesk explain <code>`.
 */
export const CODES = {
  SD001: {
    title: 'YAML syntax error',
    hint: 'fix the YAML syntax at this line',
    explain:
      "The file is not valid YAML, so nothing in it was checked. Common causes: tabs for indentation, an unclosed { or [, or a ':' missing after a key.\nExample: 'qty: { type: int' -> 'qty: { type: int }'",
  },
  SD002: {
    title: 'unknown spec file kind',
    hint: "start the file with 'app: <name>' or 'object: <name>'",
    explain:
      "A spec file must be a YAML map whose first key says what it defines: 'app' in app.yaml, 'object' in objects/<name>.yaml.\nExample: 'name: supplier' -> 'object: supplier'",
  },
  SD010: {
    title: 'unknown key',
    hint: 'remove the key or fix its spelling',
    explain:
      "The key is not part of the spec language at this place. It is often a typo; the hint lists the allowed keys. Run 'specdesk schema' for all keys.\nExample: 'requird: true' -> 'required: true'",
  },
  SD011: {
    title: 'missing required key',
    hint: 'add the key',
    explain:
      "A key that must always be present is missing.\nExample: a link field needs 'to': '{ type: link, to: supplier }'",
  },
  SD012: {
    title: 'wrong value type',
    hint: 'change the value to the expected type',
    explain:
      "The value has the wrong shape or type, e.g. text where true/false or a number is expected.\nExample: 'required: \"yes\"' -> 'required: true'",
  },
  SD013: {
    title: 'value not allowed',
    hint: 'use one of the allowed values',
    explain:
      "The value must be one of a fixed set of words.\nExample: permissions 'buyer: [read, wirte]' -> 'buyer: [read, update]'",
  },
  SD014: {
    title: 'invalid name',
    hint: 'use snake_case: a lowercase letter, then lowercase letters, digits or _ (max 63)',
    explain:
      "Names of apps, objects, fields and roles become database and API identifiers: lowercase letters, digits and _, starting with a letter, at most 63 characters.\nExample: 'Qty' -> 'qty', 'order-line' -> 'order_line'",
  },
  SD015: {
    title: 'value out of range',
    hint: 'change the value to fit the limit',
    explain:
      "A number or a length is outside the allowed range.\nExample: 'max_length: 0' -> 'max_length: 140'",
  },
  SD020: {
    title: 'unknown field type',
    hint: 'types: text, longtext, int, decimal, money, bool, date, datetime, select, multiselect, link, table, attachment',
    explain:
      "The field type is not known. Use one of the listed types; run 'specdesk schema' for the keys each type accepts.\nExample: 'type: string' -> 'type: text'",
  },
  SD030: {
    title: 'link target not found',
    hint: "set 'to' to an object of this app or to 'user'",
    explain:
      "A link field points to an object that is not defined in this app. Define the object in objects/<name>.yaml or fix the name.\nExample: 'to: suppliers' -> 'to: supplier'",
  },
  SD031: {
    title: 'duplicate object name',
    hint: 'give each object a unique name',
    explain:
      'Two files define an object with the same name. Object names are unique within an app.',
  },
  SD032: {
    title: 'reserved name',
    hint: 'rename it; the platform defines this name itself',
    explain:
      "The platform adds some fields to every record (id, tenant_id, created_at, ...) and owns object names starting with 'sd_'. A field also cannot be named like a list parameter (q, sort, limit, offset), except in a child table. Pick another name.\nExample: field 'id' -> 'code'",
  },
  SD033: {
    title: 'duplicate key or option',
    hint: 'remove or rename the duplicate',
    explain:
      'A key appears twice in the same map, or a select option is listed twice. Only one can stay.',
  },
  SD034: {
    title: 'default not in options',
    hint: 'set default to one of the select options',
    explain:
      "The default of a select field must be one of its options.\nExample: 'options: [draft, done], default: new' -> 'default: draft'",
  },
  SD035: {
    title: 'invalid naming pattern',
    hint: 'tokens: {YYYY} {YY} {MM} {DD} {####} or {<field>}, e.g. "PO-{YYYY}-{####}"',
    explain:
      "Naming builds record names from tokens in braces: {YYYY} {YY} {MM} {DD} for dates, {###} (1-10 #) for a counter, {field} for a field value.\nExample: 'PO-{YYYY}-{seq}' -> 'PO-{YYYY}-{####}'",
  },
  SD036: {
    title: 'undeclared role',
    hint: "add the role to 'roles' in app.yaml",
    explain:
      "app.yaml declares 'roles', and permissions use a role that is not in that list. Add the role to app.yaml or fix the name.",
  },
  SD037: {
    title: 'nested table',
    hint: 'a table field cannot contain another table field',
    explain:
      'A table field holds child rows; a child row cannot contain another table. Model the deeper level as a separate object with a link.',
  },
  SD038: {
    title: 'object name does not match file name',
    hint: 'name the file <object>.yaml or change the object name',
    explain:
      "Each object lives in objects/<object>.yaml so that people and agents can find it by name. Rename the file or the object.\nExample: objects/client.yaml with 'object: customer' -> objects/customer.yaml",
  },
  SD039: {
    title: 'inconsistent limits',
    hint: 'make min <= max and scale <= precision',
    explain:
      "Limits contradict each other: min is above max, or scale (digits after the point) is above precision (all digits).\nExample: '{ min: 10, max: 5 }' -> '{ min: 5, max: 10 }'",
  },
  SD040: {
    title: 'app file missing or repeated',
    hint: 'keep exactly one app.yaml in the app root',
    explain:
      "An app directory needs exactly one app.yaml with 'app: <name>' at its root, next to the objects/ folder.",
  },
  SD041: {
    title: 'title field not found',
    hint: "set 'title_field' to a text-like field of this object",
    explain:
      "'title_field' names the field shown for a record in links, lists and titles. It must be a field of the object itself (not inside a table).\nExample: 'title_field: name' -> 'title_field: supplier_name'",
  },
  SD042: {
    title: 'name too long for the database',
    hint: 'shorten the name',
    explain:
      "Names become PostgreSQL identifiers (max 63 bytes). The schema is app_<app> and a table field's rows live in <object>__<field>, so those combinations must fit too.\nExample: a 40-character object with a 30-character table field -> shorten one of them",
  },
  SD043: {
    title: 'currency missing',
    hint: "add 'currency: <ISO 4217 code>' to app.yaml; if records differ, also rates (schema)",
    explain:
      "Money fields store amounts only; the app has a main currency, set in app.yaml. Records may have their own (object key currency); sums then convert with the app's rates, without a hook.\nExample: 'currency: TRY'",
  },
  SD058: {
    title: 'names can clash',
    hint: 'add a counter to naming ({####}), or unique: true to a field in it',
    explain:
      'The name of a record is unique. A naming without a counter and without a unique field gives two records the same name sooner or later, and the second one is refused. With `unique: true` on the field people read at that field what is taken.\nExample: \'naming: "{city}"\' -> \'naming: "{city}-{###}"\'',
  },
  SD064: {
    title: 'a rate does not read as it looks (warning)',
    hint: 'format: percent is stored as the fraction: max: 1 is 100%, scale: 4 holds 12.55%',
    explain:
      'A decimal with `format: percent` is a fraction: 0.05 in formulas, limits, defaults and the API, and 5% for people, who also type 5. Its scale has two places more than the percent. This is a warning: the app still runs.\nExample: discount: { type: decimal, format: percent, max: 100 } -> discount: { type: decimal, format: percent, scale: 4, max: 1 }',
  },
  SD063: {
    title: 'belongs does not fit',
    hint: 'one link of an object may say belongs: true, to an object that belongs to nothing itself',
    explain:
      "`belongs: true` on a link says that the record is a part of the linked one: nobody changes, adds or deletes it while the state of that record locks it (workflow.locked), and it is deleted and restored with it.\nExample: 'job: { type: link, to: job, required: true, belongs: true }' on job_line",
  },
  SD062: {
    title: 'default cannot be worked out here',
    hint: 'due: { type: date, default: = lent_on + 14 }',
    explain:
      'A default that starts with = is an expression: the platform works the value out while nobody typed another. A computed field has no default, and a workflow starts in its `initial` state.\nExample: due: { type: date, computed: lent_on + 14, default: today } -> due: { type: date, default: = lent_on + 14 }',
  },
  SD061: {
    title: 'code cannot be used',
    hint: 'sku: { type: text, code: qr }',
    explain:
      "`code: qr` or `code: code128` on a text draws it under its value, on forms and prints. A scanner that types finds the record in the search, so the field has to be one of the object's `search` (every text is, when the object has no such list). Rows of a table have none.\nExample: search: [name] -> search: [name, sku]",
  },
  SD060: {
    title: 'pattern cannot work',
    hint: "pattern: '[A-Z]{2}-\\d{4}', pattern_message: {en: .., tr: ..}",
    explain:
      'A pattern says what the whole text looks like, with the usual signs of a regular expression: [A-Z], \\d, \\w, \\p{L}, ., |, ( ), ?, *, + and {2,4}. No ^ and $ are needed. It cannot look around ((?=..), \\b) or repeat what a group found (\\1): so no pattern can take long. pattern_message is what the person reads. An empty value is not asked; use required.\nExample: "plate: { type: text, pattern: \'\\d{2} [A-Z]{1,3} \\d{2,4}\', pattern_message: { en: Like 34 ABC 123, tr: 34 ABC 123 gibi } }"',
  },
  SD059: {
    title: 'fields cannot be unique together',
    hint: 'unique: [[room, starts_at]]',
    explain:
      'unique on an object lists groups of its fields; no two records have the same values in all fields of a group. The message stands at the first one. A record with an empty value in the group is not compared, and a deleted one does not count. One field alone gets `unique: true` itself.\nExample: unique: [[room, starts_at], [employee, year]]',
  },
  SD057: {
    title: 'copy cannot follow',
    hint: '<field>: { type: text, fetch: <link>.<field>, live: true }, without required, default or limits',
    explain:
      "A field with fetch keeps what it copied when the record was saved. With `live: true` it follows: a new value at the source, or another link on the way, reaches the copy in the same save, and nobody types it. The source has the rules for the value, so the copy takes no required, default, unique, write, filter or limits. A copy cannot follow another copy that follows, or a count; go to the field itself, over two links at most. A record in a locked state keeps what it says.\nExample: 'course_name: { type: text, fetch: session.course.name, live: true }'",
  },
  SD056: {
    title: 'rule cannot work',
    hint: 'checks: {<name>: {must: ends_at >= starts_at, message: {en: .., tr: ..}, field: <where it stands>}}',
    explain:
      "A rule between the fields of a record: `must` is a formula as in computed fields that gives yes or no, `message` is what the person reads when it does not hold, `field` is where that stands (the first field of the formula when left out). It is asked for a new record and when a value it reads changes. An empty value breaks no rule; ask for it with required or `x != null`.\nExample: 'end_after_start: { must: ends_at >= starts_at, message: { en: A session cannot end before it starts, tr: Oturum başlamadan bitemez } }'\nWith `none` instead of `must` no other record of that object may meet `where`, in which {field} is a value of the record that is saved; it is asked for a new record, when such a value changes, or with `on` by the named transitions.\nExample: 'one_at_a_time: { none: loan, where: \"customer={customer}&status=lent&due[lt]=$today\", on: [lend], message: { en: Something is overdue, tr: Gecikmiş bir şey var } }'",
  },
  SD055: {
    title: 'count or sum cannot work',
    hint: 'count: <object> on an int, sum: <object>.<field>; where: <filter>; via: <its link here>',
    explain:
      "A field can count the records of another object that link here, or sum one of their number fields. The platform keeps the value right and nobody types it, so it takes no default, formula or write roles. It is stored: where has no $user, $now or $today, and it does not count over another count. With several links here, via names one. A limit goes on a formula: min on it refuses the record that would break it.\nExample: 'seats_taken: { type: int, count: booking, where: status=confirmed }' and 'seats_left: { type: int, computed: seats - seats_taken, min: 0 }'",
  },
  SD054: {
    title: 'email cannot work',
    hint: 'emails: {<name>: {on: create|<transition>, to: <email field>, subject, text, print: <print view>}}',
    explain:
      'An email to somebody outside goes on a new record (on: create), after a transition (on: <its name>) or some days before or after a date (date with before or after), one of these. It is written by the platform, so there is no $user in where. An admin turns it on at /admin/emails before anything leaves.\nExample: \'confirmed: { on: confirm, to: attendee_email, subject: "Booking {record_name}", text: "Dear {attendee_name}, we expect you.", print: confirmation }\'',
  },
  SD053: {
    title: 'keeping time cannot work',
    hint: 'keep: { after: <date field or created_at>, for: 10 years, then: erase|delete, where: <filter> }',
    explain:
      'Records are kept for a time that starts at one of their dates; then their personal fields are erased, or they are deleted for good. Erasing needs a field with `personal: true`. The platform does it at night, so there is no $user in where, and only after an admin turned it on at /admin/personal.\nExample: keep: { after: closed_at, for: 2 years, then: erase, where: status=closed }',
  },
  SD052: {
    title: 'personal data is copied to an unmarked field (warning)',
    hint: 'personal: true on the copy as well',
    explain:
      'A field with `personal: true` is found, taken out and erased when somebody asks for it. A computed or fetched field that repeats it, or a record name built from it, is not: the name would stay there. Mark the copy too, or do not copy. This is a warning: the app still runs.\nExample: contact_email: { type: text, fetch: contact.email } -> contact_email: { type: text, fetch: contact.email, personal: true }',
  },
  SD051: {
    title: 'reminder cannot work',
    hint: 'reminders: {<name>: {date: <date field>, before: <days> or after: <days>, notify: [{to, title}]}}',
    explain:
      'A reminder counts days from a date or datetime field of its object: before (up to the day) or after, not both. It is sent once a day by the platform, so there is no $user in where.\nExample: \'ends_soon: { date: ends_on, before: 30, where: status=active, notify: [{ to: sales, title: "{name} ends on {ends_on}" }] }\'',
  },
  SD050: {
    title: 'currency setup is incomplete',
    hint: 'app.yaml: currencies + rates; the object: currency: { field: <select>, date: <date> }',
    explain:
      "Records may have amounts in other currencies (D-248). app.yaml lists them (`currencies: [EUR, USD]`, the app's own stays in `currency`) and names the object with the rates: fields `currency` (select), `date` (date) and `rate` (decimal; 1 EUR in the app's currency). An object says which select holds its currency and whose date counts; one money field stays in the app's currency with `currency: app`.\nExample: currency: { field: currency, date: order_date }",
  },
  SD044: {
    title: 'invalid link filter',
    hint: 'write field=value or field[op]=value with fields of the target object',
    explain:
      "A link field's filter limits which target records the picker offers; it uses the list query language on the target object. A value can be {field}: a field of the same record, also one with fetch: its value is known once that link is chosen.\nExample: supplier: { type: link, to: supplier, filter: active=true }; contact: { type: link, to: contact, filter: 'customer={customer}' }",
  },
  SD046: {
    title: 'invalid search field',
    hint: 'list text, longtext or select fields of this object (or record_name with naming)',
    explain:
      "'search' lists the fields a q= search looks in. Without it: the record name, the title field and the text fields.\nExample: search: [supplier_name, city, notes]",
  },
  SD047: {
    title: 'invalid row rule',
    hint: 'write field=value or field[op]=value joined by &, on fields of the object or of a record it links to',
    explain:
      "A permission's where limits every operation of the role to the records that meet the filter; values can be $user, $now-4h or $today.\nExample: requester: { ops: [read], where: status=published }; agent: { ops: [read, update], where: assigned_to=$user }; over one or two links: trainer: { ops: [read], where: trainer.user=$user }; over the rows of a table or the parts of a linked record: guide: { ops: [read], where: tour.tour_guide.guide.user=$user }",
  },
  SD048: {
    title: 'invalid field permission',
    hint: 'read and write list the roles that may see and set the field',
    explain:
      "A field's read and write name roles, among those the object's permissions let in. What a role cannot read must not reach it through a computed or fetched field, the title, the record name or a notice.\nExample: internal_notes: { type: longtext, read: [agent, lead] }; priority: { type: select, options: [low, high], default: low, write: [agent] }",
  },
  SD049: {
    title: 'multiselect option with a comma',
    hint: 'write the option without commas and outer spaces; the label may have them',
    explain:
      "Filters, imports and exports write several values as a,b, so an option value of a multiselect has no comma.\nExample: options: ['a, b'] -> options: [{value: a_b, label: 'a, b'}]",
  },
  SD045: {
    title: 'invalid fetch',
    hint: 'write fetch: <link field>.<field of its target> with the same type',
    explain:
      'A field with fetch copies a value from the record its link points to, when the field is empty on save. The link is a field of the same object (or the same child row); the path may go over a second link.\nExample: price: { type: money, fetch: item.last_price }; price: { type: money, fetch: session.course.price }',
  },
  HK001: {
    title: 'hook not found',
    hint: 'export a function with this name from hooks/<object>.ts or hooks/_shared.ts',
    explain:
      "Hooks are TypeScript functions named in the object spec per event (before_save, after_save, before_delete, after_delete, after_restore). The server loads hooks/<object>.ts and hooks/_shared.ts and calls the export with this name: (ctx, doc, prev?) => void | Promise<void>. ctx: tenantId, userId, roles, now, records (same transaction, full access), fail(field, code, message).\nExample: hooks: { before_save: check_dates } + 'export function check_dates(ctx, doc) {...}'",
  },
  HK002: {
    title: 'hook file does not parse',
    hint: 'fix the syntax; use only erasable TypeScript (no enum, namespace or parameter properties)',
    explain:
      "Hook files are loaded by Node with its type stripping: plain TypeScript whose types can simply be erased. Syntax errors and syntax that needs compiling (enum, namespace, constructor parameter properties) stop the server from loading the file.\nExample: 'enum Level { Low, High }' -> 'const Level = { Low: 0, High: 1 } as const'",
  },
  HK003: {
    title: 'a hook asks the machine',
    hint: 'use ctx: now, today, records; or end the line with // allow HK003: <reason>',
    explain:
      "A hook gets time and records from ctx, so the same input gives the same result in a test, in a replay and on every server. In hooks/ these are refused: Date.now(), new Date() without an argument, performance.now(), Math.random(), random values of crypto, fetch, process.env, and imports of fs, child_process, net, http, https and their like. A job (hooks/_jobs.ts) may ask other programs; there only the clock and chance are refused. A line that has to do it says why in a comment on it or on the line before: // allow HK003: <reason>; check --json lists these lines. The check reads the text and finds mistakes, not malice: hooks are code of the app and run with its rights.\nExample: 'doc.closed_at = new Date().toISOString()' -> 'doc.closed_at = ctx.now.toISOString()'",
  },
  HK004: {
    title: 'the types of hooks are behind the spec',
    hint: 'write them again: specdesk types <dir>',
    explain:
      "hooks/_types.d.ts tells the compiler and the editor which fields each object has. The server does not read it, so this is a warning: the app runs, but a new field is unknown to a typed hook. 'specdesk types <dir>' writes the file again, and scaffold, the studio and the write tools of the MCP server do so by themselves. An app that wants no types deletes it.\nExample: 'specdesk types examples/purchasing'",
  },
  HK005: {
    title: 'a hook names what the app does not have',
    hint: 'objects, fields and options as in the spec; what each holds is in hooks/_types.d.ts',
    explain:
      '\'specdesk check\' and hook_write compile the files in hooks/ against the fields of the spec, with nothing to install. A field, object or option that is not there is told with its line, also in a hook without types; one that imports Objects from ./_types.d.ts is checked like any typed code. It is a warning: the app runs, and fails only where the hook gets to that line.\nExample: "doc.custmer" -> "doc.customer"',
  },
  SC001: {
    title: 'bad compact field',
    hint: 'write name:type, then >target for links, =a|b for selects, ! for required',
    explain:
      'specdesk scaffold object takes fields as a comma list of name:type entries. Links name their target with >, selects list options with = separated by |, and ! makes the field required. Tables are not part of the compact syntax: add them to the YAML.\nExample: --fields "code:text!,qty:decimal,supplier:link>supplier!,status:select=draft|done"',
  },
  WF001: {
    title: 'unknown workflow state',
    hint: 'use an option of the workflow field',
    explain:
      "Workflow states are the options of the select field named in workflow.field; initial, final, from and to must be one of them.\nExample: 'to: aproved' -> 'to: approved'",
  },
  WF002: {
    title: 'unreachable state',
    hint: 'add a transition to it, or remove the option',
    explain:
      "Every option of the workflow field must be reachable from the initial state through transitions; otherwise no record can ever get there.\nExample: options [draft, sent, archived] with only draft -> sent: add 'archive: { from: sent, to: archived }'",
  },
  WF003: {
    title: 'transition from a final state',
    hint: 'remove the state from final or from the transition',
    explain:
      "States listed under workflow.final have no way out. A transition whose from includes one contradicts that.\nExample: final: [received] + 'reopen: { from: received, to: draft }' -> drop received from final",
  },
  WF004: {
    title: 'role cannot run the transition',
    hint: 'use a role listed under permissions',
    explain:
      "A transition's roles must have a permission on the object. Without roles, the roles that may update the object run it; if none may, list roles explicitly.\nExample: 'roles: [aprover]' -> 'roles: [approver]'",
  },
  WF005: {
    title: 'not a field the transition can use',
    hint: 'name a stored field of this object',
    explain:
      "require lists fields that must have a value (a table: at least one row); set writes fields when the transition runs. Both need fields of this object; set cannot write computed, table, attachment or the workflow field itself (use to).\nExample: 'set: { approver: $user }' -> 'set: { approved_by: $user }'",
  },
  WF006: {
    title: 'workflow field not readonly',
    hint: 'add readonly: true to the field',
    explain:
      "The workflow field changes only through transitions, so it must be readonly; forms and the API then refuse direct edits.\nExample: 'status: { type: select, options: [...] }' -> add 'readonly: true'",
  },
  WF007: {
    title: 'workflow field not a select',
    hint: 'name a select field of this object',
    explain:
      "workflow.field names the select field that holds the state; its options are the states.\nExample: 'field: state' -> 'field: status'",
  },
  WF008: {
    title: 'unknown notification target',
    hint: 'use a role, a link-to-user field or $creator',
    explain:
      "notify.to names who hears about a transition: a role with a permission on the object (every member with that role), a link field to user (that user) or $creator (who created the record). The user who runs the transition is never notified.\nExample: 'to: aprover' -> 'to: approver'",
  },
  WF009: {
    title: 'unknown placeholder in notification title',
    hint: 'use {field} of this object, {customer} for the title of a linked record, {customer.city} for a field of it',
    explain:
      "A notification title is text; {name} is replaced with the record's value of that field (formatted as text), {record_name} with its name, {customer} with the title of the linked record and {customer.city} with a field of it, over one link. A table or an attachment cannot be said in a title: count its rows in a computed field.\nExample: 'title: \"{recordname} needs approval\"' -> '{record_name}'",
  },
  WF010: {
    title: 'amend cannot work',
    hint: 'list states a record is closed in, and keep amends and replaced_by free',
    explain:
      "workflow.amend lets people replace a closed record with a corrected one. A record in the initial state is still open, so it is changed instead; and the platform keeps the two records' links in amends and replaced_by, so no field may have those names.\nExample: 'amend: { from: [draft, sent] }' -> 'amend: { from: [sent] }'",
  },
  WF011: {
    title: 'approval by each role needs roles',
    hint: 'name two or more roles on the transition, or a number: approvals: 2',
    explain:
      "approvals: each lets a transition run once somebody of every role under roles has agreed; one person stands for one role. With a single role that is one person, as without approvals.\nExample: 'approve: { from: pending, to: approved, roles: [finance, director], approvals: { need: each, if: total > 50000 } }'",
  },
  WF012: {
    title: 'transition sends an unknown print',
    hint: 'name a print view of the object that has `send`',
    explain:
      '`send` on a transition opens the window that emails a print of the record, once the transition ran. The print view says where it goes.\nExample: views: order_print: { type: print, send: { to: supplier.email } } and transitions: order: { from: approved, to: ordered, send: order_print }',
  },
  WF013: {
    title: 'not_by names nobody',
    hint: 'not_by: [created_by, <link field to user>, <transition>]',
    explain:
      "`not_by` on a transition names people who may not run it, so that a second person looks at the record: whoever created it, whom a link field to user names, or whoever ran another transition on it. Those who stand in for them may not do it in their place either.\nExample: 'approve: { from: pending, to: approved, roles: [approver], not_by: [created_by, submit] }'",
  },
  JB001: {
    title: 'invalid cron schedule',
    hint: "use 5 fields: minute hour day month weekday, e.g. '0 6 * * *'",
    explain:
      "A job's cron has five fields, on the clock of app.yaml `timezone` (else UTC): minute (0-59), hour (0-23), day of month (1-31), month (1-12), day of week (0-6, 0 = Sunday). Each is *, a number, a range a-b, a list a,b or a step */n.\nExample: 'cron: daily' -> 'cron: \"0 6 * * *\"' (06:00 every day)",
  },
  JB002: {
    title: 'job hook not found',
    hint: 'export a function with this name from hooks/_jobs.ts',
    explain:
      "A job runs a hook exported by hooks/_jobs.ts (or hooks/_shared.ts): (ctx) => void | Promise<void>, once per tenant. ctx: tenantId, now, job, records (full access), notify(to, title, record?).\nExample: jobs: { overdue: { cron: '0 6 * * *', hook: flag_overdue } } + 'export async function flag_overdue(ctx) {...}'",
  },
  RT001: {
    title: 'route function not found',
    hint: 'export a function with this name from hooks/_routes.ts',
    explain:
      "app.yaml `routes` are addresses the app adds to its API, at /api/v1/_app/<name>. The function of each has the name of the route (or `hook`) and is exported by hooks/_routes.ts (or hooks/_shared.ts): (ctx, takes) => what it gives.\nExample: routes: { free_rooms: { method: get, roles: [clerk], takes: { day: { type: date, required: true } }, gives: { room: { type: link, to: room } }, many: true } } + 'export async function free_rooms(ctx, takes) {...}'",
  },
  RT002: {
    title: 'a function no route names',
    hint: "add it to routes: in app.yaml, or write it without 'export'",
    explain:
      "What hooks/_routes.ts exports are routes, and nobody reaches one that app.yaml does not name. A helper of several routes stands there without `export`, or in hooks/_shared.ts.\nExample: 'export function hours(a, b) {...}' -> 'function hours(a, b) {...}'",
  },
  RT003: {
    title: 'bad field of a route',
    hint: 'takes, gives: fields with a type and what a value has to be, as on an object',
    explain:
      'What a route takes and gives are fields: a type (no table, no attachment), `required`, limits, `options`, `to` and, in `takes`, a `default`. What is about storing and showing a field (unique, computed, widget) says nothing there. Several rows are `many: true` of the route.\nExample: takes: { day: { type: date, default: today }, hall: { type: select, options: [north, south] } }',
  },
  RT004: {
    title: 'bad server or time limit of a route',
    hint: 'servers: { maker: { url: https://.., headers: { authorization: Bearer ${MAKER_KEY} }, timeout: 5s } }',
    explain:
      "`servers` in app.yaml are the other servers the routes may ask, each with its address, what is sent along and how long an answer may take (default 10s, up to 60s). A key never stands in the file: `${NAME}` is read from the environment of the server. Such a question stands in a function of its own, the `ask` of the route, which runs before the transaction. `timeout` of a route limits all of it (default 30s, up to 5m).\nExample: headers: { x-api-key: abc123 } -> headers: { x-api-key: '${MAKER_KEY}' }",
  },
  WH001: {
    title: 'unknown webhook event',
    hint: 'use <object>.insert, .update, .delete or .<transition>',
    explain:
      "app.yaml `webhooks` POST a signed JSON body (event, object, id, version, record) when records change. Each `on` entry is '<object>.<event>': insert, update, delete, restore or a transition name of the object's workflow (a transition sends only its own event).\nExample: webhooks: { erp: { url: 'https://erp.example.com/hooks', on: [purchase_order.approve], secret_env: ERP_SECRET } }",
  },
  FM001: {
    title: 'unknown name in a form',
    hint: 'use an object, role and fields of the app',
    explain:
      'app.yaml `forms` are pages for people without an account, at /f/<name>. Each names an object, the role it writes as and the fields it asks; `required` may only name asked fields.\nExample: forms: { contact: { object: ticket, role: website, fields: [subject, description, email], required: [email], thanks: We answer within a day } }',
  },
  FM002: {
    title: 'field cannot be on a form',
    hint: 'leave it out; for a link, offer some records or let a hook fill it in',
    explain:
      "A stranger must not learn about other records from a form. A link needs `offer`: which records are on the list (`where`) and which of their fields everybody may see (`show`; no links, long texts, tables, personal data or fields only some roles read). A refused unique value would tell that it exists; so would a record name without a counter ({####}). Tables, readonly, hidden, computed and workflow fields, and fields the form's role may not write, cannot be asked either. `set` gives a fixed value to a field the form does not ask.\nExample: forms: { book: { object: booking, role: website, fields: [session, attendee], offer: { session: { where: 'status=open&left[gt]=0', show: [title, starts_at, left] } } } }\nExample: 'fields: [subject, customer]' with customer a link -> ask email, and let a before_save hook find the customer",
  },
  FM003: {
    title: 'form cannot make a valid record',
    hint: 'ask the field, give it a value in set or a default, or make it optional in the object',
    explain:
      'A field the object requires is neither asked nor set and has no default, so every record sent would be refused. Where only people with an account must fill it in, make it optional and use `require_if` in the form view.\nExample: ticket.customer is required -> make it optional, or give it a default',
  },
  FM004: {
    title: 'role of a form is not create-only',
    hint: 'make a role for forms that may only create',
    explain:
      "Anybody on the internet writes with the role of a form, so it may create the form's object and read, change or delete nothing anywhere in the app. It has no `where` either: the form could not say why a record is refused.\nExample: roles: [..., website]; ticket permissions: { website: [create] }",
  },
  SG001: {
    title: 'unknown name in a signal',
    hint: 'use a role and an object of the app; in a component a signal of app.yaml',
    explain:
      'app.yaml `signals` are values that come from outside and change often, kept without a table. Each names the roles that `read` and `write` it; with `of: <object>` each key is a record of that object, seen by those who may read the record. Components name signals in `useSignal` and `signals`.\nExample: signals: { temperature: { type: decimal, unit: °C, of: machine, write: [sensor] } }',
  },
  SG002: {
    title: 'signal named like an object',
    hint: 'give the signal another name',
    explain:
      'Signals and objects are named in the same places, so a name means one of them only.\nExample: object machine and signals: { machine: {...} } -> signals: { machine_state: {...} }',
  },
  SG003: {
    title: 'a signal nobody may read or write',
    hint: 'write: [<role>], and read: [<role>] unless `of` says who reads',
    explain:
      'A signal needs a role that sends its values and one that sees them. Without `read`, a signal with `of` is seen by every role that may read the object; one without `of` has to say it. A role that may not read the object can neither read nor write a value of one of its records.\nExample: signals: { queue: { type: int, read: [clerk], write: [counter] } }',
  },
  SG004: {
    title: 'bad time in a signal',
    hint: "a number and ms, s, m, h or d: '500ms', '2s', '5m'",
    explain:
      '`every` is the least time between two values of one key (default 1s, from 250ms to 1h); those that come faster are left out, the last one is kept. `stale_after` is how long a value counts as fresh (default 1m, or three times `every`; at most 7d); it must be longer than `every`.\nExample: temperature: { type: decimal, every: 5s, stale_after: 1m, ... }',
  },
  SG005: {
    title: 'signal key does not fit its type',
    hint: 'unit: int and decimal; options: select; sample: values of the type',
    explain:
      'A signal is an int, a decimal, a bool, a select with `options` or a text of at most 200 characters. `unit` is for numbers. `sample` gives the values shown with sample data.\nExample: state: { type: select, options: [running, stopped], sample: [running], ... }',
  },
  SG007: {
    title: '`back` of an alert is far from its limit (warning)',
    hint: "back says how far below '>80' it has to be: back: 5 is over at 75",
    explain:
      '`back` is a distance from the limit, not a value: `>8` with `back: 1` is over at 7, with `back: 7` at 1. This one is more than half of the limit. This is a warning: the app still runs.\nExample: alerts: [{ when: ">8", back: 7, to: chief }] -> alerts: [{ when: ">8", back: 1, to: chief }]',
  },
  SG006: {
    title: 'bad alert of a signal',
    hint: "alerts: [{ when: '>80', for: 1m, to: chief }, { silent: 5m, to: chief }]",
    explain:
      '`alerts` of a signal tell people by a notice: `when` is a limit of a number (`>80`, or `>max_heat`: a number field of its record) that it is past, or the value of a choice or yes/no signal (`stopped`, `true`) that it has, for as long as `for` says (default 1m), `silent` how long no value came. `to` names roles that may read the signal, or with `of` a field of the record that links to a user. It is told once, and once when it is over: well again for as long; `back` says how far on the good side a number has to be for that.\nExample: temperature: { type: decimal, of: machine, write: [sensor], alerts: [{ when: ">80", for: 1m, back: 5, to: chief }] }',
  },
  TH001: {
    title: 'invalid theme color',
    hint: 'use #rrggbb or a preset: blue, indigo, violet, teal, green, orange, red, pink',
    explain:
      "app.yaml `theme.accent` is the main color of the UI: buttons, links, the selected menu item. Write a hex color (#rrggbb) or a preset name. Dark mode is derived from it.\nExample: theme: { accent: '#007685', neutral: slate, radius: large }",
  },
  TH002: {
    title: 'accent contrast too low',
    hint: 'use a darker accent; the hint names a passing step',
    explain:
      "The accent is used as link text on the page background and under white button text, so it needs a WCAG AA contrast of 4.5:1 against both. Light colors like yellow fail; the hint names the closest darker color with the same hue that passes.\nExample: accent: '#f2c94c' fails; use the darker step the hint names",
  },
  FL001: {
    title: 'bad file type in accept',
    hint: "use a MIME type ('image/png'), a family ('image/*') or an extension ('.pdf')",
    explain:
      "An attachment field's accept list limits which files can be uploaded. Each entry is a MIME type, a MIME family ending in /* or a file extension starting with a dot.\nExample: 'accept: [png, pdf]' -> 'accept: [image/png, .pdf]'",
  },
  FL002: {
    title: 'bad max_size',
    hint: "write a size like '5MB', '200KB' or a number of bytes",
    explain:
      "max_size is the largest file an attachment field accepts: a positive number of bytes or a number with B, KB, MB or GB (1 KB = 1024 B). Without it the limit is 25 MB.\nExample: 'max_size: 5 megabytes' -> 'max_size: 5MB'",
  },
  EX001: {
    title: 'expression syntax error',
    hint: 'fix the expression at the given column',
    explain:
      "Expressions (computed, conditions) use a small language: numbers, 'text', true/false/null, field names, table.field inside aggregates, + - * /, = != < <= > >=, and/or/not, parentheses and functions.\nExample: 'qty x price' -> 'qty * price'",
  },
  EX002: {
    title: 'unknown field in expression',
    hint: 'use a field of this object (or of the table inside an aggregate)',
    explain:
      "An expression can read fields of its own object; a child-table field reads its own row, and of the record '<object>.<field>'. 'table.field' names a child-table field.\nExample: 'qty * prise' -> 'qty * price'",
  },
  EX003: {
    title: 'table field outside an aggregate',
    hint: 'wrap table values in sum/min/max/avg, count the rows with count(table)',
    explain:
      "A child table has many rows, so its values are only read through an aggregate.\nExample: 'lines.amount' -> 'sum(lines.amount)'; rows: 'count(lines)'. A line reads its record as 'order.guests', but not what the record works out itself.",
  },
  EX004: {
    title: 'type mismatch in expression',
    hint: 'use values of the type the operator or field needs',
    explain:
      "Arithmetic needs numbers, and/or/not need true/false, comparisons need the same type; a computed field's expression must give the field's type.\nExample: 'subject * 2' -> 'qty * 2'",
  },
  EX005: {
    title: 'computed fields depend on each other',
    hint: 'break the cycle: one of the fields must not read the other',
    explain:
      "Computed fields are evaluated in dependency order, so they cannot read each other in a circle.\nExample: 'a: b + 1' and 'b: a - 1' -> make one of them a plain field",
  },
  EX006: {
    title: 'unknown function or wrong arguments',
    hint: 'functions: sum min max avg count round ceil floor coalesce if today now hours_between add_minutes add_months weekday month year',
    explain:
      "sum/min/max/avg(table.field expr), count(table), round(x, places), coalesce(a, b, ...), if(condition, a, b), today(), now(). A date takes days: due + 14, today() - due.\nExample: 'total(lines.amount)' -> 'sum(lines.amount)'",
  },
  VW001: {
    title: 'unknown object in a view',
    hint: 'use an object name from objects/',
    explain:
      "A view, related list or page block names an object that is not defined.\nExample: 'object: purchase_orders' -> 'object: purchase_order'",
  },
  VW002: {
    title: 'unknown field in a view',
    hint: 'use a field of the object (or record_name, created_at, updated_at)',
    explain:
      "Views list fields by name; the name must exist on the view's object. System columns (id, record_name, version, created_at/by, updated_at/by) are allowed too.\nExample: 'columns: [supplier, total]' -> 'columns: [supplier, grand_total]'",
  },
  VW003: {
    title: 'field type not allowed here',
    hint: 'pick a field of the type the view key needs',
    explain:
      "Some view keys need a certain field type: kanban group_by and calendar color_by a select field, calendar date_field/end_field a date or datetime, sum/avg/min/max a number, related link_field a link to the form's object, tree parent a link of the object to itself, gantt start/end two date or datetime fields.\nExample: 'group_by: supplier' -> 'group_by: status'",
  },
  VW004: {
    title: 'invalid query in a view',
    hint: 'write filters as field=value or field[op]=value joined by &, sorts as -a,b',
    explain:
      "View filters, sorts and rules use the list query language of the API; values must fit the field. Dynamic values: $user on user links, $now-4h on datetimes, $today+7d on dates, and the first day of a period: $week, $month, $quarter, $year, $month-1 (the month before).\nExample: 'filter: status != cancelled' -> 'filter: status[ne]=cancelled'",
  },
  VW005: {
    title: 'duplicate in views',
    hint: 'list each field once; keep one views file per object',
    explain:
      "A field appears twice in one view or layout, or two files define views for the same object.\nExample: two sections both list 'status' -> keep it in one",
  },
  VW006: {
    title: 'unknown view reference',
    hint: 'use an object name, page:<name>, or a view name that exists',
    explain:
      "Menu items, links and list blocks refer to objects, pages and views by name; the name must exist.\nExample: 'items: [page:hom]' -> 'items: [page:home]'",
  },
  VW007: {
    title: 'unknown view or block type',
    hint: 'use one of the listed types',
    explain:
      "Object views have type list, form, kanban, calendar, master_detail, tree, gantt, report or print. Page blocks are single-key maps: text, kpi, chart, list or links.\nExample: 'type: board' -> 'type: kanban'",
  },
  VW008: {
    title: 'report has too many groups',
    hint: 'group a report by at most 3 fields',
    explain:
      "A report groups by up to 3 fields (dates by day, week, month, quarter or year); more makes a table nobody reads and a slow query.\nExample: 'group_by: [supplier, status, unit, order_date:month]' -> 'group_by: [supplier, order_date:month]'",
  },
  VW009: {
    title: 'report reads a wrong child table',
    hint: 'use <table>.<field> of one table field',
    explain:
      "A report may group and sum the rows of one table field: '<table>.<field>' reads the child rows joined to their parent, plain names read the parent. All dotted names of a report must name the same table field.\nExample: 'measures: [sum:lines.quantity, sum:notes.hours]' -> 'measures: [sum:lines.quantity]'",
  },
  VW010: {
    title: 'wrong signed or sided report measure',
    hint: 'minus and a|-b groups work with sum and count',
    explain:
      "A report measure may take ' where <filter>' (only matching rows) and ' minus <filter>' (matching rows count negative, sum and count only). A group 'a|-b' counts each row once per side with a value, '-' sides negative; the sides are fields of one type, and only sum and count add up over them.\nExample: 'group_by: [to_warehouse|-from_warehouse]', 'measures: [sum:lines.quantity]' -> stock per warehouse",
  },
  VW011: {
    title: 'menu item listed twice',
    hint: 'remove the second entry; scaffold already adds a new object to the menu',
    explain:
      "Each menu item appears once. 'scaffold object' adds the new object to the last menu group, so adding it again by hand lists it twice.\nExample: 'items: [book, loan, loan]' -> 'items: [book, loan]'",
  },
  VW012: {
    title: 'block wider than the grid',
    hint: 'lower span, or raise the columns of the page or section',
    explain:
      "A page has `columns` (1..4, default 4) on wide screens; a section may set its own. A block's `span` is how many of them it takes; it cannot be more than there are. Tablets use 2 columns (`span_md`), phones stack every block.\nExample: columns: 3 with span: 4 -> span: 3",
  },
  VW013: {
    title: 'empty layout group',
    hint: 'add blocks, or remove the section or tab',
    explain:
      'A `section`, a `tabs` block and each tab need at least one block to show.\nExample: tabs: [{label: Open, blocks: [{list: {object: purchase_order}}]}]',
  },
  VW014: {
    title: 'layout nested too deep',
    hint: 'put sections and tabs at the top of the page blocks',
    explain:
      'Sections and tabs group the blocks of a page; they do not nest inside each other (one level keeps pages readable on phones and in the text form).\nExample: blocks: [{section: {...}}, {tabs: [...]}]',
  },
  VW015: {
    title: 'picture block without one source',
    hint: 'use assets (src or images) or object and field',
    explain:
      "An `image` shows `src` (an image under the app's assets/) or the attachment `field` of an `object` (the newest record matching `filter` that has a file). A `gallery` shows `images` (assets) or that field of up to `limit` records. Use one source; `filter` and `limit` belong to records.\nExample: {image: {src: assets/cover.png, object: item}} -> {image: {src: assets/cover.png}}",
  },
  VW016: {
    title: 'record block without one record',
    hint: 'pick the record by id, or by filter, sort and mine: true; or use form: true',
    explain:
      'A `record` block shows one record: by `id`, the first match of `filter` (by `sort`, default -updated_at) or the newest record the signed-in user created (`mine: true`). With `form: true` it is a small form that creates a record, so it takes none of these and no `history`.\nExample: {record: {object: task, id: 0193..., filter: status=open}} -> {record: {object: task, filter: status=open}}',
  },
  VW017: {
    title: 'page nobody finds',
    hint: 'add page:<name> to a menu group its roles see, or link to it',
    explain:
      'A warning. A page is reached from the menu, from a link on another page, or as `home`. This one has none of these, or its `roles` and the `roles` of its menu group have nobody in common.\nExample: menu: [{items: [task]}], pages: {stats: ...} -> menu: [{items: [task, page:stats]}]',
  },
  VW018: {
    title: 'page filter that cannot work',
    hint: 'give it fields of one kind, and a block over one of its objects',
    explain:
      "A page's `filters` hold for all its blocks: `on` names the field each object is asked by. The fields mean one thing: all dates, all links to the same object (or `id` of that object itself), all selects with the same options, or all texts; also over links (lift.city). At least one block shows records of an object in `on`.\nExample: filters: { status: { on: { order: status, item: unit } } } -> filters: { status: { on: { order: status } }, unit: { on: { item: unit } } }",
  },
  VW019: {
    title: 'limits that contradict each other',
    hint: 'let the limits leave each other room',
    explain:
      "`marks` give a number a meaning: danger, warning or success, each with one limit. The worst one that holds wins, so a warning inside a danger is never shown, and a number cannot be good and bad at once.\nExample: marks: { danger: '>100', warning: '>200' } -> marks: { danger: '>200', warning: '>100', success: '<=100' }",
  },
  VW020: {
    title: 'watch that cannot work',
    hint: "marks: { danger: '<10' }, watch: { to: <a role that reads the whole report> }",
    explain:
      "`watch` on a measure of a report tells the roles in `to` when a row passes its warning or danger limit, or stands out from the others (above_peers, below_peers). The number is counted once for everybody, so these roles have to read every record of the report, the records its groups link to and all its fields. `for` (30m, 2h, 3d) waits until it has lasted that long, `back` says how far on the good side it has to be before it is over.\nExample: {measure: 'sum:qty', marks: {danger: '<10'}, watch: {to: buyer, for: 2h, back: 5}}",
  },
  VW021: {
    title: 'code of a record cannot be used',
    hint: "naming: 'IT-{####}' in the object, or code: qr",
    explain:
      '`code` on a form or print view stands for the record: `qr` opens its address with the camera of a phone, `code128` is its number, which a scanner types into the search. So the object needs a naming, and its `search`, when it has one, record_name.\nExample: label: { type: print, code: qr }',
  },
  VW022: {
    title: 'draft that cannot be used',
    hint: "draft: [<states of the workflow>], or draft: { where: 'total[gt]=300' }",
    explain:
      '`draft` on a print view lists the states of the workflow in which the word DRAFT stands across every page, on screen, on paper and in the PDF. So the object needs a workflow. `where` says it by a condition on the record, with `states` or alone; everybody who may print the record has to be able to read its fields, or the print would be silent for some.\nExample: order_print: { type: print, draft: { states: [draft], where: total[gt]=300&checked=false } }',
  },
  VW023: {
    title: 'label that cannot be printed',
    hint: 'paper: { width: 62, height: 29 }, or sheet: { columns: 3, rows: 8, margin: [13, 7], gap: [0, 2.5] }',
    explain:
      'A print view with `paper` is one label of that size, for a label printer; with `sheet` its labels lie on A4 or Letter. All sizes are in millimetres; `margin` and `gap` take one number, or two: top and bottom, then left and right. A label has a title, `header`, `sections` and `code`, no tables, totals, footer, draft or send.\nExample: shelf: { type: print, header: [sku], code: qr, sheet: { columns: 3, rows: 8 } }',
  },
  VW024: {
    title: 'view for a role that sees none of it',
    hint: 'roles: [<roles that may read the object>]',
    explain:
      '`roles` of a view (a report, a board, a print, a second list) name who gets to see it: for others it is not in the menu, the tabs or the links, and its address and its file say that there is no such view. It hides no data: who may read the records gets the same numbers from the list and the API; `read` on a field hides the field. A role that may not read the object would never see the view.\nExample: weights: { type: report, group_by: [cellar], roles: [master] }',
  },
  CM001: {
    title: 'unknown component',
    hint: 'add components/<name>.ts and components/<name>.tsx, or fix the name',
    explain:
      'A `component` block names an app component: components/<name>.ts declares its props and its text form, components/<name>.tsx its React view.\nExample: {component: {name: order_steps, props: {object: purchase_order}}}',
  },
  CM002: {
    title: 'broken component file',
    hint: "export const props = { name: 'type' } and export function text(props, data, ctx)",
    explain:
      "components/<name>.ts must export `props`, an object literal of type strings (string, number, boolean, object, string[]; '?' for optional), and `text(props, data, ctx)`, the text form `render --text` prints. `data(props)` returning {object, query} is optional. A .tsx view needs its .ts file.\nExample: export const props = { object: 'object', limit: 'number?' }",
  },
  CM003: {
    title: 'wrong component props',
    hint: 'give the props the component declares, with their types',
    explain:
      "A component block's props must match the component's `props` declaration: no unknown props, every prop without '?' given, numbers as numbers, objects as names of spec objects.\nExample: props: {object: purchase_order, limit: '5'} -> props: {object: purchase_order, limit: 5}",
  },
  CM004: {
    title: 'component is not a field widget',
    hint: "a widget component declares value: { value: 'string?' }",
    explain:
      '`widget: <name>` on a field shows its value with an app component on forms and lists. The component gets `value`, `field` (the field name) and `record`; it must declare `value` and no other required prop. Widgets go on top-level fields. With `export const edits = ["text"]` it also edits fields of these types on forms, through `onChange`.\nExample: status: { type: select, widget: status_steps }',
  },
  CM005: {
    title: 'component reaches for an object or a route wrongly',
    hint: "name one of the app; an object it changes stands in writes, a route it calls in calls: export const writes = ['order'] as const",
    explain:
      "A view reads records with `useRecords('order', query)` and `useRecord('order', id)`, and changes them with `useActions('order')` or `<Steps object=\"order\" record={r} />`. What it changes it says in components/<name>.ts: `export const writes = ['order'] as const`, by the name of the object or of a prop of type 'object'. The rights are those of the person who looks at it. A route with `method: get` is asked with `useRoute('free_rooms', takes)`, one with `method: post` with `useCall('book_all')`, and both stand in `export const calls = ['free_rooms', 'book_all'] as const`.\nExample: export const writes = ['fault'] as const;",
  },
  PK001: {
    title: 'package not found',
    hint: 'put the package in <app>/packages/<name>/ or install it into node_modules',
    explain:
      "app.yaml `use` names packages: '<name>@<range>' or a relative path. A name is looked up in <app>/packages/<name>/, in node_modules folders upwards, in the folders of SPECDESK_PACKAGES and in the packages that ship with specdesk; the folder must hold specdesk.yaml.\nExample: 'use: [contact@^1]' -> 'use: [contacts@^1]'",
  },
  PK002: {
    title: 'package version outside the range',
    hint: 'widen the range in app.yaml or update the package',
    explain:
      "The version in the package's specdesk.yaml must match the range after '@': 1.2.3 (exact), 1 or 1.x (any 1.*), ^1.2.0 (1.2.0 up to 2), ~1.2.0 (1.2.*), >=1.2.0 or *.\nExample: 'contacts@^2' with version 1.4.0 -> 'contacts@^1.4'",
  },
  PK003: {
    title: 'package name mismatch',
    hint: "use the name given in the package's specdesk.yaml, once",
    explain:
      "The name in `use` must be the `package` of the folder it finds, and each package is used once.\nExample: 'use: [contacts, contacts@^1]' -> 'use: [contacts@^1]'",
  },
  PK004: {
    title: 'package provides list is wrong',
    hint: 'list every objects/ and views/ file of the package under provides',
    explain:
      "specdesk.yaml `provides` lists what the package ships so a reader (or agent) can trust it without opening the folder: provides.objects names objects/<name>.yaml files, provides.views names views/<name>.yaml files.\nExample: 'provides: { objects: [contact] }' with objects/address.yaml too -> 'provides: { objects: [address, contact] }'",
  },
  PK005: {
    title: 'not allowed in a package',
    hint: 'move it into the app',
    explain:
      "A package ships objects, views and their hooks. The app owns app.yaml, the menu and pages (views/_app.yaml) and scheduled jobs (hooks/_jobs.ts), so these are not read from a package.\nExample: packages/contacts/views/_app.yaml -> add the menu entry to the app's views/_app.yaml",
  },
  PK006: {
    title: 'extend of an unknown object',
    hint: 'extend an object that exists (usually one from a package)',
    explain:
      "A file with 'extend: <object>' adds fields to an object defined elsewhere, usually in a package, and may replace its permissions. The object must exist.\nExample: 'extend: contacts' -> 'extend: contact'",
  },
  PK007: {
    title: 'extension field already defined',
    hint: 'give the new field another name',
    explain:
      "An extension adds fields; it cannot change or redefine a field the object already has. The message names the file that defines it.\nExample: extend: contact with 'email: text' when the package has email -> 'work_email: text'",
  },
  VW025: {
    title: 'no form shows the parts of a record (warning)',
    hint: 'name them under `related` of its form view',
    explain:
      'Records with `belongs: true` are part of another one. Its page shows them only when the form view names them under `related`; people may type them there then. This is a warning: the app still runs, and the parts are found in their own list.\nExample: views/job.yaml: views: { form: { type: form, related: [{ object: job_line, link_field: job }] } }',
  },
  VW026: {
    title: 'a page has blocks, or is one component',
    hint: 'type: dashboard or page with blocks, type: component with component',
    explain:
      'A page of type `dashboard` or `page` is made of blocks. One of type `component` is drawn by a component of the app alone, over the whole width, or with `window: true` over the whole window; it has no blocks, columns or header. Title, icon, roles, filters and the menu are the same for all.\nExample: pages: { hall: { type: component, label: Hall, component: { name: hall_plan, props: { hall: north } } } }',
  },
  IN001: {
    title: 'missing translation (warning)',
    hint: 'add the language to the text, or use specdesk i18n export/import',
    explain:
      "app.yaml `languages` lists the app's languages (first = default). Every label, title, footer and page text should have each of them; a missing one shows another language. This is a warning: the app still runs.\nExample: 'label: { en: Supplier }' -> 'label: { en: Supplier, tr: Tedarikçi }'",
  },
  IN002: {
    title: 'names without a label in a second language (warning)',
    hint: 'specdesk i18n export <dir> --lang <l> --missing lists them; import writes their labels',
    explain:
      "Without a label the app makes a name itself: purchase_order -> Purchase Order. That is one language only. In an app with several `languages` the names of objects, fields, options, steps, views and pages need a label in each. One line for a language, with the files that have most.\nExample: 'options: [open]' -> 'options: [{ value: open, label: { en: Open, tr: Açık } }]'",
  },
  IN003: {
    title: 'a language that is not spoken there (warning)',
    hint: 'write the text in that language, or leave the language out',
    explain:
      "The screens are in English and Turkish, so another entry of `languages` changes nothing there. Emails go out in any language: `lang:` of the email names a field that says it, and each value needs a subject and a text. A text in a language nobody can get is said too; a member gets English or Turkish, everybody else what `lang` says, else the first of `languages`.\nExample: 'lang: client.language' with options en, tr, de -> 'subject: { en: ..., tr: ..., de: ... }'",
  },
} as const;

export type Code = keyof typeof CODES;
