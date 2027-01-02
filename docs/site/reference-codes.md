# Reference: diagnostic codes

<!-- Generated from specdesk explain by packages/cli/src/reference.ts; do not edit. -->

Every message is `file:line CODE message` and usually a one-line hint. `specdesk explain <code>` prints the same text.

## SD — Spec

| Code | Meaning | Hint |
| --- | --- | --- |
| SD001 | YAML syntax error | fix the YAML syntax at this line |
| SD002 | unknown spec file kind | start the file with 'app: \<name\>' or 'object: \<name\>' |
| SD010 | unknown key | remove the key or fix its spelling |
| SD011 | missing required key | add the key |
| SD012 | wrong value type | change the value to the expected type |
| SD013 | value not allowed | use one of the allowed values |
| SD014 | invalid name | use snake_case: a lowercase letter, then lowercase letters, digits or _ (max 63) |
| SD015 | value out of range | change the value to fit the limit |
| SD020 | unknown field type | types: text, longtext, int, decimal, money, bool, date, datetime, select, multiselect, link, table, attachment |
| SD030 | link target not found | set 'to' to an object of this app or to 'user' |
| SD031 | duplicate object name | give each object a unique name |
| SD032 | reserved name | rename it; the platform defines this name itself |
| SD033 | duplicate key or option | remove or rename the duplicate |
| SD034 | default not in options | set default to one of the select options |
| SD035 | invalid naming pattern | tokens: {YYYY} {YY} {MM} {DD} {####} or {\<field\>}, e.g. "PO-{YYYY}-{####}" |
| SD036 | undeclared role | add the role to 'roles' in app.yaml |
| SD037 | nested table | a table field cannot contain another table field |
| SD038 | object name does not match file name | name the file \<object\>.yaml or change the object name |
| SD039 | inconsistent limits | make min \<= max and scale \<= precision |
| SD040 | app file missing or repeated | keep exactly one app.yaml in the app root |
| SD041 | title field not found | set 'title_field' to a text-like field of this object |
| SD042 | name too long for the database | shorten the name |
| SD043 | currency missing | add 'currency: \<ISO 4217 code\>' to app.yaml; if records differ, also rates (schema) |
| SD044 | invalid link filter | write field=value or field[op]=value with fields of the target object |
| SD045 | invalid fetch | write fetch: \<link field\>.\<field of its target\> with the same type |
| SD046 | invalid search field | list text, longtext or select fields of this object (or record_name with naming) |
| SD047 | invalid row rule | write field=value or field[op]=value joined by &, on fields of the object or of a record it links to |
| SD048 | invalid field permission | read and write list the roles that may see and set the field |
| SD049 | multiselect option with a comma | write the option without commas and outer spaces; the label may have them |
| SD050 | currency setup is incomplete | app.yaml: currencies + rates; the object: currency: { field: \<select\>, date: \<date\> } |
| SD051 | reminder cannot work | reminders: {\<name\>: {date: \<date field\>, before: \<days\> or after: \<days\>, notify: [{to, title}]}} |
| SD052 | personal data is copied to an unmarked field (warning) | personal: true on the copy as well |
| SD053 | keeping time cannot work | keep: { after: \<date field or created_at\>, for: 10 years, then: erase\|delete, where: \<filter\> } |
| SD054 | email cannot work | emails: {\<name\>: {on: create\|\<transition\>, to: \<email field\>, subject, text, print: \<print view\>}} |
| SD055 | count or sum cannot work | count: \<object\> on an int, sum: \<object\>.\<field\>; where: \<filter\>; via: \<its link here\> |
| SD056 | rule cannot work | checks: {\<name\>: {must: ends_at \>= starts_at, message: {en: .., tr: ..}, field: \<where it stands\>}} |
| SD057 | copy cannot follow | \<field\>: { type: text, fetch: \<link\>.\<field\>, live: true }, without required, default or limits |
| SD058 | names can clash | add a counter to naming ({####}), or unique: true to a field in it |
| SD059 | fields cannot be unique together | unique: [[room, starts_at]] |
| SD060 | pattern cannot work | pattern: '[A-Z]{2}-\d{4}', pattern_message: {en: .., tr: ..} |
| SD061 | code cannot be used | sku: { type: text, code: qr } |
| SD062 | default cannot be worked out here | due: { type: date, default: = lent_on + 14 } |
| SD063 | belongs does not fit | one link of an object may say belongs: true, to an object that belongs to nothing itself |
| SD064 | a rate does not read as it looks (warning) | format: percent is stored as the fraction: max: 1 is 100%, scale: 4 holds 12.55% |

## EX — Expressions

| Code | Meaning | Hint |
| --- | --- | --- |
| EX001 | expression syntax error | fix the expression at the given column |
| EX002 | unknown field in expression | use a field of this object (or of the table inside an aggregate) |
| EX003 | table field outside an aggregate | wrap table values in sum/min/max/avg, count the rows with count(table) |
| EX004 | type mismatch in expression | use values of the type the operator or field needs |
| EX005 | computed fields depend on each other | break the cycle: one of the fields must not read the other |
| EX006 | unknown function or wrong arguments | functions: sum min max avg count round ceil floor coalesce if today now hours_between add_minutes add_months weekday month year |

## VW — Views

| Code | Meaning | Hint |
| --- | --- | --- |
| VW001 | unknown object in a view | use an object name from objects/ |
| VW002 | unknown field in a view | use a field of the object (or record_name, created_at, updated_at) |
| VW003 | field type not allowed here | pick a field of the type the view key needs |
| VW004 | invalid query in a view | write filters as field=value or field[op]=value joined by &, sorts as -a,b |
| VW005 | duplicate in views | list each field once; keep one views file per object |
| VW006 | unknown view reference | use an object name, page:\<name\>, or a view name that exists |
| VW007 | unknown view or block type | use one of the listed types |
| VW008 | report has too many groups | group a report by at most 3 fields |
| VW009 | report reads a wrong child table | use \<table\>.\<field\> of one table field |
| VW010 | wrong signed or sided report measure | minus and a\|-b groups work with sum and count |
| VW011 | menu item listed twice | remove the second entry; scaffold already adds a new object to the menu |
| VW012 | block wider than the grid | lower span, or raise the columns of the page or section |
| VW013 | empty layout group | add blocks, or remove the section or tab |
| VW014 | layout nested too deep | put sections and tabs at the top of the page blocks |
| VW015 | picture block without one source | use assets (src or images) or object and field |
| VW016 | record block without one record | pick the record by id, or by filter, sort and mine: true; or use form: true |
| VW017 | page nobody finds | add page:\<name\> to a menu group its roles see, or link to it |
| VW018 | page filter that cannot work | give it fields of one kind, and a block over one of its objects |
| VW019 | limits that contradict each other | let the limits leave each other room |
| VW020 | watch that cannot work | marks: { danger: '\<10' }, watch: { to: \<a role that reads the whole report\> } |
| VW021 | code of a record cannot be used | naming: 'IT-{####}' in the object, or code: qr |
| VW022 | draft that cannot be used | draft: [\<states of the workflow\>], or draft: { where: 'total[gt]=300' } |
| VW023 | label that cannot be printed | paper: { width: 62, height: 29 }, or sheet: { columns: 3, rows: 8, margin: [13, 7], gap: [0, 2.5] } |
| VW024 | view for a role that sees none of it | roles: [\<roles that may read the object\>] |
| VW025 | no form shows the parts of a record (warning) | name them under `related` of its form view |
| VW026 | a page has blocks, or is one component | type: dashboard or page with blocks, type: component with component |

## WF — Workflows

| Code | Meaning | Hint |
| --- | --- | --- |
| WF001 | unknown workflow state | use an option of the workflow field |
| WF002 | unreachable state | add a transition to it, or remove the option |
| WF003 | transition from a final state | remove the state from final or from the transition |
| WF004 | role cannot run the transition | use a role listed under permissions |
| WF005 | not a field the transition can use | name a stored field of this object |
| WF006 | workflow field not readonly | add readonly: true to the field |
| WF007 | workflow field not a select | name a select field of this object |
| WF008 | unknown notification target | use a role, a link-to-user field or $creator |
| WF009 | unknown placeholder in notification title | use {field} of this object, {customer} for the title of a linked record, {customer.city} for a field of it |
| WF010 | amend cannot work | list states a record is closed in, and keep amends and replaced_by free |
| WF011 | approval by each role needs roles | name two or more roles on the transition, or a number: approvals: 2 |
| WF012 | transition sends an unknown print | name a print view of the object that has `send` |
| WF013 | not_by names nobody | not_by: [created_by, \<link field to user\>, \<transition\>] |

## HK — Hooks

| Code | Meaning | Hint |
| --- | --- | --- |
| HK001 | hook not found | export a function with this name from hooks/\<object\>.ts or hooks/_shared.ts |
| HK002 | hook file does not parse | fix the syntax; use only erasable TypeScript (no enum, namespace or parameter properties) |
| HK003 | a hook asks the machine | use ctx: now, today, records; or end the line with // allow HK003: \<reason\> |
| HK004 | the types of hooks are behind the spec | write them again: specdesk types \<dir\> |
| HK005 | a hook names what the app does not have | objects, fields and options as in the spec; what each holds is in hooks/_types.d.ts |

## JB — Jobs

| Code | Meaning | Hint |
| --- | --- | --- |
| JB001 | invalid cron schedule | use 5 fields: minute hour day month weekday, e.g. '0 6 * * *' |
| JB002 | job hook not found | export a function with this name from hooks/_jobs.ts |

## SC — Scaffold

| Code | Meaning | Hint |
| --- | --- | --- |
| SC001 | bad compact field | write name:type, then \>target for links, =a\|b for selects, ! for required |

## FL — Files

| Code | Meaning | Hint |
| --- | --- | --- |
| FL001 | bad file type in accept | use a MIME type ('image/png'), a family ('image/*') or an extension ('.pdf') |
| FL002 | bad max_size | write a size like '5MB', '200KB' or a number of bytes |

## SG — Signals

| Code | Meaning | Hint |
| --- | --- | --- |
| SG001 | unknown name in a signal | use a role and an object of the app; in a component a signal of app.yaml |
| SG002 | signal named like an object | give the signal another name |
| SG003 | a signal nobody may read or write | write: [\<role\>], and read: [\<role\>] unless `of` says who reads |
| SG004 | bad time in a signal | a number and ms, s, m, h or d: '500ms', '2s', '5m' |
| SG005 | signal key does not fit its type | unit: int and decimal; options: select; sample: values of the type |
| SG006 | bad alert of a signal | alerts: [{ when: '\>80', for: 1m, to: chief }, { silent: 5m, to: chief }] |
| SG007 | `back` of an alert is far from its limit (warning) | back says how far below '\>80' it has to be: back: 5 is over at 75 |

## DV — Validation

| Code | Meaning | Hint |
| --- | --- | --- |
| DV001 | value required | give a value; required fields cannot be empty |
| DV002 | wrong value type | give a value of the field type |
| DV003 | text too long | shorten the text to max_length |
| DV004 | value too small | give a value \>= min |
| DV005 | value too large | give a value \<= max |
| DV006 | not an option | use one of the select options |
| DV007 | invalid format | give a valid email, phone number or http(s) URL |
| DV008 | too many digits | round to the allowed decimal places or use a smaller number |
| DV009 | field cannot be set | readonly and computed fields are set by the platform, one with write by the roles named there |
| DV010 | linked record not found | link to an existing record of the same tenant |
| DV011 | table needs rows | add at least one row |
| DV012 | invalid date | a date is 2026-01-31, a time 2026-01-31T09:30Z or with an offset; specdesk data takes 2026-01-31T09:30 on the clock of the app too |
| DV013 | linked record not allowed | pick a record that matches the link field's filter |
| DV014 | changes only through transitions | run a workflow transition: POST /\<object\>/\<id\>/_transition/\<name\>, in a hook or job ctx.records.transition('\<object\>', id, '\<name\>') |
| DV015 | transition not from this state | list allowed ones with GET /\<object\>/\<id\>/_transitions |
| DV016 | transition condition not met | change the record so the transition's if holds |
| DV017 | field required for transition | fill the field, then run the transition again |
| DV018 | files are uploaded, not written | upload with POST /api/v1/\<object\>/\<id\>/files/\<field\> |
| DV019 | no record with this key | give the id, record name, title or a unique field value of an existing record |
| DV020 | key matches several records | give the id or a unique field value |
| DV021 | value not above the bound | give a value \> gt |
| DV022 | value not below the bound | give a value \< lt |
| DV023 | value taken since the delete | change that record first, then restore this one |
| DV024 | linked record deleted | restore the linked record first |
| DV025 | record under itself | pick a parent that is not below this record (a tree view uses the field) |
| DV026 | another correction since | delete the corrected record that took its place first |
| DV027 | waits for others | somebody else has to approve it, see _transitions |
| DV028 | over a limit of a linked record or of this one | the message names the record and its limit or rule: change that one first, or give this one another value |
| DV029 | a rule of the object is broken | change one of the values it compares, see checks in the object file |
| DV030 | text does not fit the pattern | see pattern of the field in the object file |
| DV031 | needs a second person | somebody who did not prepare the record runs it, see not_by of the transition |

## DA — Data

| Code | Meaning | Hint |
| --- | --- | --- |
| DA001 | unknown object | use an object name from the spec |
| DA002 | unknown field | remove the field or check its name with 'specdesk schema' |
| DA003 | record not found | check the id; deleted records are not found |
| DA004 | version conflict | reload the record and apply the change again |
| DA005 | invalid query | filter and sort on scalar fields or id, record_name, created_at, updated_at |
| DA006 | invalid id | ids are UUIDs |
| DA007 | unknown transition | use a transition name from the object's workflow |
| DA011 | value required | give a value for the field |
| DA012 | linked record not found | link to an existing record id of the target object |
| DA013 | value breaks a rule | see max_length, min, max and options of the field |
| DA014 | value not unique | another record already has this value, or these values together |
| DA015 | invalid value | give a value of the field type |
| DA016 | no exchange rate | add the rate of that currency for that day or an earlier one |
| DA017 | cannot be corrected | the object's workflow.amend says from which states and by whom |
| DA018 | replaced record | work on the corrected record that took its place |
| DA019 | locked record | workflow.locked names this state: run a transition out of it, or correct the record with '_amend' |
| DA020 | key used before | the record it made was deleted or is not yours; send a new Idempotency-Key |
| DA021 | import cannot be taken back | its records must be as the import left them; correct the ones that changed by hand |
| DA022 | too many rows for one file | filter the list, or export it as CSV |
| DA023 | signal value not taken | the message says what is wrong with it; specdesk schema signals |
| DA024 | code too fine for the label printer | its bars or squares would be under what a reader takes: a printer of 300 dpi, a larger label, or a shorter text |
| DA025 | other records need it | delete those first, or link them to another record |

## IM — Import

| Code | Meaning | Hint |
| --- | --- | --- |
| IM001 | unknown column | name a field (or its label) in the header row |
| IM002 | column cannot be imported | child tables are not imported; leave the column out |
| IM003 | cannot read value | write the value as the export does |
| IM004 | linked record not found | use the id or the exact title of an existing record |
| IM005 | link title is not unique | use the record id instead of the title |
| IM006 | bad CSV | one header row, then one row per record; quote cells with , or " |
| IM007 | bad upsert key | upsert by record_name or a unique field, with a value in every row |
| IM008 | Excel file not taken | plain values on the first sheet of an .xlsx file: no formulas, macros or links to files |

## PE — Permissions

| Code | Meaning | Hint |
| --- | --- | --- |
| PE001 | permission denied | the spec's permissions decide which roles may do this |
| PE002 | outside the key limits | the integration key lists the objects it may read and write; issue one with more |
| PE003 | agents only propose | send the change as a proposal (POST /_proposals); a person approves it |
| PE004 | outside your rows | a record you write must meet your permission's where rule |

## QL — List queries

| Code | Meaning | Hint |
| --- | --- | --- |
| QL001 | unknown field | filter and sort on fields listed by 'specdesk schema' |
| QL002 | unknown operator | operators: eq ne gt gte lt lte in has like null was never weekday hour |
| QL003 | operator not allowed for this field | like works on text fields only |
| QL004 | invalid value | give a value of the field type |
| QL005 | invalid paging | limit 1..500, offset \>= 0 |
| QL006 | invalid aggregate | group=\<field\>[&by=day\|week\|month\|quarter\|year\|weekday\|hour][&_stack=\<field\>][&_top=\<n\>][&_across=\<field\>[:\<unit\>]]&count&sum\|avg\|min\|max=\<number field\>; or _reached=\<workflow field\>, or _points=\<x\>,\<y\> |
| QL007 | nothing to search | add 'search: [fields]' to the object |

## MG — Migrations

| Code | Meaning | Hint |
| --- | --- | --- |
| MG001 | table would be dropped | add 'renamed_from' if the object was renamed, or allow destructive changes |
| MG002 | column would be dropped | add 'renamed_from' if the field was renamed, or allow destructive changes |
| MG003 | type change may lose data | keep the old type, or allow destructive changes |
| MG004 | app rename is not supported | keep the app name; renaming the database schema is not automated yet |
| MG010 | migration statement failed | fix the data or the spec, then plan again; nothing was changed |
| MG011 | recompute needs the spec | apply with the spec model (specdesk db apply does); nothing was changed |
| MG012 | a record breaks the new limit | correct that record, or change min, max, gt or lt; nothing was changed |
| MG013 | records have the same values | correct or delete one of them, then apply again; nothing was changed |
| MG014 | records have an option that goes | specdesk db apply \<dir\> --move \<object\>.\<field\>:\<old\>=\<new\> --user \<email\> gives them another one; or keep the option; nothing was changed |
| MG015 | values cannot be moved | specdesk db move \<dir\> \<object\>.\<field\> \<old\>=\<new\> [...], or =\<value\> for empty ones; nothing was changed |
| MG016 | records have no value for a required field | specdesk db apply \<dir\> --fill \<object\>.\<field\>=\<value\> --user \<email\> gives them one; or leave out required; nothing was changed |
| MG017 | records break a new limit | correct them in the app, which runs with the spec before, or change the limit; nothing was changed |

## PL — Platform

| Code | Meaning | Hint |
| --- | --- | --- |
| PL001 | invalid email | give an address like name@example.com |
| PL002 | email already registered | use the existing user or another email |
| PL003 | not a member of the tenant | add the user with specdesk admin add-member |
| PL004 | no such user | create it with specdesk admin create-user |
| PL005 | no such tenant | list tenants or create one with specdesk admin |
| PL006 | saved filter not found | list the saved filters of the object |
| PL007 | may not share | sharing a saved filter needs a role that may create the object |
| PL008 | invalid value | give a value of the expected form |
| PL009 | already set up | admin init runs once on an empty database; use create-tenant and create-user |
| PL010 | database from a newer specdesk | run the specdesk release that wrote it, or restore a backup made by this one |
| PL011 | invalid integration name | use lower case letters, digits, _ and -, starting with a letter (erp-sync) |
| PL012 | no such integration | list them with 'specdesk admin integration list' |
| PL013 | integration exists | rotate its key with 'specdesk admin integration rotate' |
| PL014 | invalid rate limit | give requests per minute, e.g. --rate 120 |
| PL015 | comment not found | list the comments of the record |
| PL016 | may not change the comment | only its author edits a comment; its author or a role that may delete the record deletes it |
| PL017 | mentioned person cannot read the record | mention a member who may read it, or write the name without @ |
| PL018 | comments are off | the object has comments: false in its spec |
| PL019 | assignee cannot read the record | assign a member who may read it (specdesk admin add-member) |
| PL020 | assignment not found | list the assignments of the record |
| PL021 | already assigned | change the due date of the open assignment instead |
| PL022 | may not change the assignment | assigning needs update permission on the record; the assignee may mark it done |
| PL023 | bad timeline cursor | pass `before` exactly as the previous page returned it in `next` |
| PL024 | proposal not found | list the open proposals (GET /_proposals) |
| PL025 | proposal already decided | an approved or rejected proposal stays as it is; propose again |
| PL026 | proposal is stale | the record changed after it was proposed; reject it and propose again from the current record |
| PL027 | no such person | list the people of the tenant (GET /_admin/people) |
| PL028 | invalid roles | give one or more roles of the app, or admin |
| PL029 | account of another tenant | the operator adds it with specdesk admin add-member; after its owner confirms the account is theirs |
| PL030 | last admin | give another person who has signed in the admin role first |
| PL031 | no password links | PASSWORD_LOGIN=false: sign in with the provider |
| PL032 | link does not work | ask an admin for a new one |
| PL033 | person is deactivated | activate the person first |
| PL034 | password refused | use a longer one, not your email address |
| PL035 | too many report emails | remove one you no longer read |
| PL036 | report email not found | list yours (GET /_report_mails) |
| PL037 | cannot repeat like this | an object allows it with repeat: true; the next day is tomorrow or later |
| PL038 | stand-in refused | name an active member and the days: { user, from, to } as 'YYYY-MM-DD' |
| PL039 | too many calendar addresses | take one back you no longer use |
| PL040 | calendar address not found | list yours (GET /_calendars) |
| PL041 | organisation detail not accepted | see the message for what fits |
| PL042 | message not accepted | see the message for what fits |
| PL043 | too many messages sent | go on tomorrow |
| PL044 | no second step on this server | the operator sets SECRET_KEY (docs: Sign-in, The second step) |
| PL045 | second step not as expected | see GET /_auth/second-step |
| PL046 | keeping time not as expected | look at GET /_admin/keeping again |
| PL047 | one is being made already | wait until it is ready |
| PL048 | no file to fetch | ask for a new one; a ticket works once, for a minute |
| PL049 | not for yourself | use your account page (/_account) |
| PL050 | email rule not as expected | look at GET /_admin/emails again; sending needs SMTP_URL |
| PL051 | silence refused | hours: 1 to 720; to be told again DELETE, or null for keys of a signal |
| PL052 | nothing to silence | look at GET /_watches again; who is told (`to` of the watch or alert) may silence it |

## AU — Authentication

| Code | Meaning | Hint |
| --- | --- | --- |
| AU001 | not signed in | send Authorization: Bearer \<token\> |
| AU002 | wrong email or password | check both; ask an admin for a new password link |
| AU003 | tenant required | pass tenant: \<id\> |
| AU004 | too many attempts | wait and try again later |
| AU005 | roles beyond this token | a key may only get roles the current token has |
| AU006 | admin only | sign in as a user with the admin role |
| AU007 | rate limit of the key | wait retry-after seconds; an admin can raise the key limit |
| AU008 | password sign-in is off | sign in with the identity provider (PASSWORD_LOGIN=false) |
| AU009 | provider sign-in failed | try again; the server log names the failed check |
| AU010 | no account for this identity | an admin adds the user, or sets OIDC_AUTO_CREATE to a role |
| AU011 | cross-site request with the session cookie | call the API from the app itself, or send the token as Authorization: Bearer |
| AU012 | agent keys only read | send the change as a proposal: POST /api/v1/_proposals with a reason |
| AU013 | live ticket invalid or expired | get a new one with POST /api/v1/_live/ticket; it lasts 60 seconds |
| AU014 | only for a signed-in person | sign in to the app; an API key may read the list but not change it |
| AU015 | a code is needed too | send code: six digits of the authenticator app, or a recovery code |
| AU016 | the code does not work | a code works once and for a minute; check the clock of the phone, or use a recovery code |
| AU017 | set up the second step first | the organisation asks for it: POST /_auth/second-step, then /_auth/second-step/confirm |
| AU018 | confirm that it is you | POST /_auth/confirm with your password (and code), then send this again |

## AP — API

| Code | Meaning | Hint |
| --- | --- | --- |
| AP001 | invalid request body | send a JSON object |
| AP002 | version required | send the record version in the body or an If-Match header |
| AP003 | no such route | see GET /api/v1/_spec for objects |
| AP004 | too many writes | the demo limits writes per address; wait a minute |
| AP005 | off in demo mode | API keys, the studio and outgoing email are off in a demo; run your own server for them |
| AP006 | upload too large | send a smaller file |
| AP007 | form not accepted | the server log says why; a visitor is told only about the fields asked |
| AP008 | too many forms sent | wait as long as Retry-After says |
| AP009 | answers wait to be read | read the answers under way first, or ask for less at once (limit=) |
| AP010 | no such parameter | GET /api/v1/openapi.json says what the route takes |
| AP011 | route without its function | a preview runs no code of the app; the server itself loads hooks/_routes.ts |
| AP500 | internal error | the server log has details |
| AP501 | hook failed | fix the hook named in the message; the write was rolled back |
| AP502 | another server did not answer as it should | nothing was saved; send it again in a moment; the server log says more |
| AP503 | the database does not answer | send it again in a moment; GET /api/v1/_health tells when it is back |
| AP504 | it took too long | ask for less: filter, a shorter period, fewer columns; QUERY_TIMEOUT sets the limit |
| AP507 | no room left on a disk | nothing was saved; whoever runs the server makes room (GET /api/v1/_health says where) |

## ST — Studio

| Code | Meaning | Hint |
| --- | --- | --- |
| ST001 | not a studio file | app.yaml, objects/\<name\>.yaml or views/\<name\>.yaml |
| ST002 | file changed since it was read | read the file again (its tag changed) and redo the edit |
| ST003 | studio role required | sign in as a user with the studio role |
| ST004 | no such spec file | GET /api/v1/_studio/files lists them |
| ST005 | preview is read-only | save the file and use the app itself |
| ST006 | no such preview | start it again: POST /api/v1/_studio/sandbox |

## UI — Browser

| Code | Meaning | Hint |
| --- | --- | --- |
| UI001 | unexpected error in the browser | reload the page; if it happens again, report the message |

## IN — Translations

| Code | Meaning | Hint |
| --- | --- | --- |
| IN001 | missing translation (warning) | add the language to the text, or use specdesk i18n export/import |
| IN002 | names without a label in a second language (warning) | specdesk i18n export \<dir\> --lang \<l\> --missing lists them; import writes their labels |
| IN003 | a language that is not spoken there (warning) | write the text in that language, or leave the language out |

## BK — Backups

| Code | Meaning | Hint |
| --- | --- | --- |
| BK001 | not a specdesk backup | give a file written by specdesk admin backup |
| BK002 | backup from a newer specdesk | restore it with the specdesk release that wrote it, or a newer one |
| BK003 | backup of another app | restore it with the app directory it came from |
| BK004 | database not empty | restore into a new database; restore never merges into existing data |
| BK005 | backup cut short | the file is incomplete; take the backup again |
| BK006 | nothing to take out | give the id of an organisation in this database; specdesk db apply comes first |

## DC — Docs site

| Code | Meaning | Hint |
| --- | --- | --- |
| DC001 | broken link | link to a page of the site (name.md) or a full URL |
| DC002 | missing anchor | link to a heading of the page: #lower-case-words |
| DC003 | page not in nav.yaml | list every page once in nav.yaml |
| DC004 | page without a title | start the page with a # heading |

## PK — Packages

| Code | Meaning | Hint |
| --- | --- | --- |
| PK001 | package not found | put the package in \<app\>/packages/\<name\>/ or install it into node_modules |
| PK002 | package version outside the range | widen the range in app.yaml or update the package |
| PK003 | package name mismatch | use the name given in the package's specdesk.yaml, once |
| PK004 | package provides list is wrong | list every objects/ and views/ file of the package under provides |
| PK005 | not allowed in a package | move it into the app |
| PK006 | extend of an unknown object | extend an object that exists (usually one from a package) |
| PK007 | extension field already defined | give the new field another name |

## CM — CM

| Code | Meaning | Hint |
| --- | --- | --- |
| CM001 | unknown component | add components/\<name\>.ts and components/\<name\>.tsx, or fix the name |
| CM002 | broken component file | export const props = { name: 'type' } and export function text(props, data, ctx) |
| CM003 | wrong component props | give the props the component declares, with their types |
| CM004 | component is not a field widget | a widget component declares value: { value: 'string?' } |
| CM005 | component reaches for an object or a route wrongly | name one of the app; an object it changes stands in writes, a route it calls in calls: export const writes = ['order'] as const |

## FM — FM

| Code | Meaning | Hint |
| --- | --- | --- |
| FM001 | unknown name in a form | use an object, role and fields of the app |
| FM002 | field cannot be on a form | leave it out; for a link, offer some records or let a hook fill it in |
| FM003 | form cannot make a valid record | ask the field, give it a value in set or a default, or make it optional in the object |
| FM004 | role of a form is not create-only | make a role for forms that may only create |

## RT — RT

| Code | Meaning | Hint |
| --- | --- | --- |
| RT001 | route function not found | export a function with this name from hooks/_routes.ts |
| RT002 | a function no route names | add it to routes: in app.yaml, or write it without 'export' |
| RT003 | bad field of a route | takes, gives: fields with a type and what a value has to be, as on an object |
| RT004 | bad server or time limit of a route | servers: { maker: { url: https://.., headers: { authorization: Bearer ${MAKER_KEY} }, timeout: 5s } } |

## TH — TH

| Code | Meaning | Hint |
| --- | --- | --- |
| TH001 | invalid theme color | use #rrggbb or a preset: blue, indigo, violet, teal, green, orange, red, pink |
| TH002 | accent contrast too low | use a darker accent; the hint names a passing step |

## WH — WH

| Code | Meaning | Hint |
| --- | --- | --- |
| WH001 | unknown webhook event | use \<object\>.insert, .update, .delete or .\<transition\> |
