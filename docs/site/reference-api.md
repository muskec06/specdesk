# Reference: REST API

<!-- Generated from specdesk openapi examples/purchasing by packages/cli/src/reference.ts; do not edit. -->

Every app gets the same routes for each object; `specdesk openapi <app-dir>` prints the full OpenAPI 3.1 document with request and response schemas. Requests carry a token (`Authorization: Bearer <token>`) or the session cookie; those who sign in, `/api/v1/_health`, `/api/v1/_brand` and the [public forms](forms.md) (`/api/v1/_forms/<name>`) need neither. Errors are `{"errors": [{"target", "code", "message", "hint", "text"}]}`; `target` is the field or parameter, `text` says it to a person in their language (their choice, else `Accept-Language`).

## In short

```sh
API=http://localhost:3000/api/v1
TOKEN=$(curl -s $API/_auth/login \
  --json '{"email": "ann@example.com", "password": "..."}' | jq -r .data.token)
alias api='curl -s -g -H "authorization: Bearer '$TOKEN'"'

# create, read, change (a change names the version it was made on), delete
api $API/item --json '{"item_code": "BOLT-8", "item_name": "Bolt M8"}'
api $API/item/<id>
api -X PATCH $API/item/<id> --json '{"version": 1, "item_name": "Bolt M8, steel"}'
api -X DELETE $API/item/<id>

# filter, search, sort, page; the same as a file
api $API'/purchase_order?status=approved&grand_total[gte]=1000&sort=-order_date&limit=20'
api $API'/supplier?q=acme'
api $API'/supplier?format=csv' > suppliers.csv
```

A change with an old version answers 409, without one 428; the header `If-Match: "1"` does the same as `version`. Filters are `field=value` or `field[op]=value` with ne, gt, gte, lt, lte, in, like, null; `has` for fields with several options.

## Platform routes

| Method | Path | Summary |
| --- | --- | --- |
| GET | `/api/v1/_spec` | The canonical app spec |
| GET | `/api/v1/_health` | Whether the server and its database answer (public) |
| GET | `/api/v1/_brand` | App name and theme for the login page (public) |
| GET | `/api/v1/openapi.json` | This document |
| POST | `/api/v1/_auth/login` | Sign in; sets the session cookie and returns the session token |
| GET | `/api/v1/_auth/oidc/start` | Browser sign-in with the OpenID Connect provider (when OIDC_ISSUER is set) |
| GET | `/api/v1/_auth/oidc/callback` | Return from the provider; sets the session cookie, or redirects to /?sso_error= |
| POST | `/api/v1/_auth/logout` | Revoke the current token and clear the cookie |
| GET | `/api/v1/_auth/me` | The current user, tenant and roles |
| PATCH | `/api/v1/_auth/me` | Choose the language of the screens and emails with `lang`; null: the one of the app |
| GET | `/api/v1/_auth/members` | Active users of this tenant (id, email, full_name); all=true adds those deactivated |
| GET | `/api/v1/_auth/keys` | Your live API keys in this tenant (never the secret) |
| POST | `/api/v1/_auth/keys` | Create an API key; the secret is returned once |
| DELETE | `/api/v1/_auth/keys/{id}` | Revoke one of your API keys |
| POST | `/api/v1/_auth/forgot` | Email a password link; the answer does not say whether the account exists |
| POST | `/api/v1/_auth/link` | Whom a password link is for: kind (invite or reset), email, full_name |
| POST | `/api/v1/_auth/password` | Use a password link: sets the password and ends the sessions of the person |
| GET | `/api/v1/_admin/people` | People of this tenant with roles, status and last use (admin role) |
| POST | `/api/v1/_admin/people` | Add a person; `link` tells whether the invitation was emailed, or holds its path once |
| PATCH | `/api/v1/_admin/people/{id}` | Change roles or active; deactivating ends sessions and keys at once |
| GET | `/api/v1/_auth/second-step` | Your second step: available on this server, on, since, recovery_codes left |
| POST | `/api/v1/_auth/second-step` | Start the set-up: a secret and otpauth URI for an authenticator app |
| POST | `/api/v1/_auth/second-step/confirm` | Turn it on with a first code; returns the recovery codes, shown only here |
| POST | `/api/v1/_auth/second-step/recovery-codes` | New recovery codes; the old ones stop working |
| GET | `/api/v1/_auth/confirm` | What POST asks you for: the password, the code of your second step |
| POST | `/api/v1/_auth/confirm` | Confirm that it is you; changes to people and keys (AU018) then work for ten minutes |
| POST | `/api/v1/_auth/second-step/off` | Turn your second step off, with your password and a code |
| GET | `/api/v1/_admin/personal` | Fields marked `personal: true` (admin role, signed in) |
| POST | `/api/v1/_admin/personal/find` | Records, comments, sent emails and accounts that name somebody (admin role) |
| POST | `/api/v1/_admin/personal/take-out` | What is stored about somebody in the picked records (admin role) |
| POST | `/api/v1/_admin/personal/erase` | Erase somebody from the picked records; without `again` tells what would go (admin role) |
| GET | `/api/v1/_admin/take-out` | Your latest file with everything of the organisation, and what is asked to fetch it (admin role) |
| POST | `/api/v1/_admin/take-out` | Make a file with everything of the organisation in the background (admin role) |
| POST | `/api/v1/_admin/take-out/{id}/ticket` | A ticket that opens the file once within a minute, for the password (admin role) |
| GET | `/api/v1/_admin/take-out/{id}/file` | The file (ZIP); only for the admin who asked, with a ticket |
| DELETE | `/api/v1/_admin/take-out/{id}` | Delete the file, or stop making it (admin role) |
| GET | `/api/v1/_admin/history` | What the nightly look at the history of records found: when, how many histories, which do not fit (at most 200); null before the first look (admin role) |
| GET | `/api/v1/_admin/keeping` | Keeping times of the spec (`keep`) with the records that would go (admin role) |
| PUT | `/api/v1/_admin/keeping/{object}` | Turn the keeping time of an object on or off (admin role) |
| GET | `/api/v1/_admin/emails` | Emails to people outside that the spec sends by itself (`emails`) (admin role) |
| PUT | `/api/v1/_admin/emails/{object}/{name}` | Turn one of these emails on or off (admin role) |
| GET | `/api/v1/_auth/account` | Your open sessions, your sign-ins and refused tries, and whether you have a password |
| DELETE | `/api/v1/_auth/sessions` | End all your sessions but this one |
| DELETE | `/api/v1/_auth/sessions/{id}` | End one of your sessions |
| PUT | `/api/v1/_auth/me/password` | Change your password; your other sessions end |
| GET | `/api/v1/_admin/sign-in` | Whether people get an email about a sign-in from a new browser (admin role) |
| PUT | `/api/v1/_admin/sign-in` | Turn the email about a new browser on or off (admin role) |
| GET | `/api/v1/_admin/people/{id}/sign-ins` | Sign-ins and refused tries of a person (admin role) |
| GET | `/api/v1/_admin/second-step` | Roles that need a second step ('*' is everybody; admin role) |
| PUT | `/api/v1/_admin/second-step` | Say who needs a second step; without one they can only set it up (admin role) |
| DELETE | `/api/v1/_admin/people/{id}/second-step` | Turn it off for somebody who lost their device (admin role, signed in) |
| POST | `/api/v1/_admin/people/{id}/link` | A new password link; older links stop working |
| GET | `/api/v1/_admin/people/{id}/history` | What was changed about a person, by whom and when (admin role) |
| GET | `/api/v1/_admin/integrations` | Integrations of this tenant with roles, limits and use (admin role) |
| POST | `/api/v1/_admin/integrations/{name}/rotate` | New key for an integration; the secret is returned once (admin role) |
| DELETE | `/api/v1/_admin/integrations/{name}` | Revoke every key of an integration (admin role) |
| GET | `/api/v1/_views/filters` | Your saved filters and the shared ones of an object |
| POST | `/api/v1/_views/filters` | Save a list filter |
| PATCH | `/api/v1/_views/filters/{id}` | Rename, change or share one of your saved filters |
| DELETE | `/api/v1/_views/filters/{id}` | Delete one of your saved filters |
| POST | `/api/v1/_views/filters/{id}/default` | Make a saved filter (yours or shared) your default list view of its object |
| DELETE | `/api/v1/_views/default` | Back to the spec's list view for an object |
| GET | `/api/v1/_notifications` | Your notifications, unread first, newest first |
| GET | `/api/v1/_search` | Search every object you may read (faz-16/02); best title matches first |
| GET | `/api/v1/_calendars` | Your calendar addresses for other programs, without their keys |
| POST | `/api/v1/_calendars` | Make an address of a calendar view that a calendar program can subscribe to |
| DELETE | `/api/v1/_calendars/{id}` | Take a calendar address back |
| GET | `/api/v1/_calendar.ics` | The calendar of an address as iCalendar (RFC 5545), with the rights its person has now |
| GET | `/api/v1/_organisation` | Name, address, tax number and contact of the organisation, for prints and emails |
| PATCH | `/api/v1/_organisation` | Change the details given (admin role, signed in; an empty text takes one out) |
| GET | `/api/v1/_organisation/logo` | The logo of the organisation |
| PUT | `/api/v1/_organisation/logo` | Set the logo: a PNG or JPEG of 512 KB at most as the body (admin role, signed in) |
| DELETE | `/api/v1/_organisation/logo` | Take the logo out (admin role, signed in) |
| GET | `/api/v1/_report_mails` | Your reports by email (only with a mail server) |
| POST | `/api/v1/_report_mails` | Get a report by email; the same report and filter again changes it |
| DELETE | `/api/v1/_report_mails/{id}` | Stop a report email |
| POST | `/api/v1/_report_mails/{id}/_send` | Send yourself one of them now; `problem` says why it could not be made |
| GET | `/api/v1/_stand_in` | Who stands in for you, and whom you stand in for |
| PUT | `/api/v1/_stand_in` | Names who runs transitions for you on some days; one person at a time |
| DELETE | `/api/v1/_stand_in` | You are back: nobody stands in for you |
| GET | `/api/v1/_work` | What waits for you: open assignments by due date, proposals you may decide |
| GET | `/api/v1/_watches` | Rows of a report past their limit now, and the last ten that are well again |
| PUT | `/api/v1/_watches/{id}/silence` | Nobody is told of it for some hours, unless it gets worse |
| DELETE | `/api/v1/_watches/{id}/silence` | Be told of it again |
| GET | `/api/v1/_proposals` | Proposals on records you may read, newest first (faz-15/05a) |
| POST | `/api/v1/_proposals` | Propose a change; nothing is written until a person approves it |
| GET | `/api/v1/_proposals/{proposal}` | One proposal |
| POST | `/api/v1/_proposals/{proposal}/approve` | Apply the change as you (your permissions, hooks, version check) |
| POST | `/api/v1/_proposals/{proposal}/reject` | Reject with an optional note; needs the right to make the change |
| POST | `/api/v1/_live/ticket` | A 60-second ticket for /_live?ticket= (faz-16/04b) |
| GET | `/api/v1/_live` | Server-Sent Events of changes you may read (faz-15/04a) |
| GET | `/api/v1/_notifications/count` | Number of your unread notifications |
| POST | `/api/v1/_notifications/read-all` | Mark all your notifications read |
| POST | `/api/v1/_notifications/{id}/read` | Mark one of your notifications read |
| GET | `/api/v1/_reports/{object}/{view}` | A report view of the app, over the rows the caller may read |

## Object routes (example: the purchasing app)

| Method | Path | Summary |
| --- | --- | --- |
| POST | `/api/v1/{object}/{id}/_send` | Email a print of the record as PDF to somebody outside (signed in, may update the record; only with a mail server) |
| GET | `/api/v1/contact/_aggregate` | Count and sum Contact records, optionally per group |
| GET | `/api/v1/contact/_deleted` | List deleted Contact records, last deleted first (needs delete permission) |
| POST | `/api/v1/contact/_import` | Create or change Contact records from CSV or Excel: all rows or none |
| GET | `/api/v1/contact/_imports` | The latest imports, for who may create records |
| POST | `/api/v1/contact/_imports/{id}/_undo` | Take an import back while nobody changed its records: all or nothing |
| POST | `/api/v1/contact/{id}/_restore` | Bring back a deleted Contact record (needs delete permission) |
| GET | `/api/v1/contact` | List Contact records |
| POST | `/api/v1/contact` | Create a Contact record |
| GET | `/api/v1/contact/{id}` | Get a Contact record |
| PATCH | `/api/v1/contact/{id}` | Update a Contact record (needs its version) |
| DELETE | `/api/v1/contact/{id}` | Delete a Contact record (it can be restored) |
| GET | `/api/v1/contact/{id}/history` | Change history of a Contact record, newest first |
| POST | `/api/v1/contact/_pdf` | Several Contact records as one PDF |
| GET | `/api/v1/contact/{id}/pdf` | A Contact record as PDF |
| GET | `/api/v1/contact/{id}/_comments` | Comments on a Contact record, oldest first |
| POST | `/api/v1/contact/{id}/_comments` | Comment on a Contact record (read permission) |
| PATCH | `/api/v1/contact/{id}/_comments/{comment}` | Edit an own comment |
| DELETE | `/api/v1/contact/{id}/_comments/{comment}` | Delete an own comment (any, with delete permission on the record) |
| GET | `/api/v1/contact/{id}/_assignments` | Assignments of a Contact record, open first |
| POST | `/api/v1/contact/{id}/_assignments` | Assign a Contact record to a member (update permission) |
| PATCH | `/api/v1/contact/{id}/_assignments/{assignment}` | Change the due date (update permission) or mark done (also the assignee) |
| DELETE | `/api/v1/contact/{id}/_assignments/{assignment}` | Remove an assignment (update permission) |
| GET | `/api/v1/contact/_timeline` | Recent activity of the Contact records the caller may read |
| GET | `/api/v1/contact/{id}/_timeline` | Activity of a Contact record: changes, transitions, comments, assignments |
| GET | `/api/v1/item/_aggregate` | Count and sum Item records, optionally per group |
| GET | `/api/v1/item/_deleted` | List deleted Item records, last deleted first (needs delete permission) |
| POST | `/api/v1/item/_import` | Create or change Item records from CSV or Excel: all rows or none |
| GET | `/api/v1/item/_imports` | The latest imports, for who may create records |
| POST | `/api/v1/item/_imports/{id}/_undo` | Take an import back while nobody changed its records: all or nothing |
| POST | `/api/v1/item/{id}/files/{field}` | Put a file on a Item record |
| GET | `/api/v1/item/{id}/files/{field}` | The file of a field for one file |
| DELETE | `/api/v1/item/{id}/files/{field}` | Take the file of a field for one file away |
| GET | `/api/v1/item/{id}/files/{field}/{file}` | One of the files of a field |
| DELETE | `/api/v1/item/{id}/files/{field}/{file}` | Take one of the files away |
| PUT | `/api/v1/item/{id}/files/{field}/{file}/small` | Give a picture its small version |
| POST | `/api/v1/item/{id}/_restore` | Bring back a deleted Item record (needs delete permission) |
| GET | `/api/v1/item` | List Item records |
| POST | `/api/v1/item` | Create a Item record |
| GET | `/api/v1/item/{id}` | Get a Item record |
| PATCH | `/api/v1/item/{id}` | Update a Item record (needs its version) |
| DELETE | `/api/v1/item/{id}` | Delete a Item record (it can be restored) |
| GET | `/api/v1/item/{id}/history` | Change history of a Item record, newest first |
| POST | `/api/v1/item/_pdf` | Several Item records as one PDF |
| GET | `/api/v1/item/{id}/pdf` | A Item record as PDF |
| GET | `/api/v1/item/{id}/_comments` | Comments on a Item record, oldest first |
| POST | `/api/v1/item/{id}/_comments` | Comment on a Item record (read permission) |
| PATCH | `/api/v1/item/{id}/_comments/{comment}` | Edit an own comment |
| DELETE | `/api/v1/item/{id}/_comments/{comment}` | Delete an own comment (any, with delete permission on the record) |
| GET | `/api/v1/item/{id}/_assignments` | Assignments of a Item record, open first |
| POST | `/api/v1/item/{id}/_assignments` | Assign a Item record to a member (update permission) |
| PATCH | `/api/v1/item/{id}/_assignments/{assignment}` | Change the due date (update permission) or mark done (also the assignee) |
| DELETE | `/api/v1/item/{id}/_assignments/{assignment}` | Remove an assignment (update permission) |
| GET | `/api/v1/item/_timeline` | Recent activity of the Item records the caller may read |
| GET | `/api/v1/item/{id}/_timeline` | Activity of a Item record: changes, transitions, comments, assignments |
| GET | `/api/v1/purchase_order/_aggregate` | Count and sum Purchase Order records, optionally per group |
| GET | `/api/v1/purchase_order/_deleted` | List deleted Purchase Order records, last deleted first (needs delete permission) |
| POST | `/api/v1/purchase_order/_import` | Create or change Purchase Order records from CSV or Excel: all rows or none |
| GET | `/api/v1/purchase_order/_imports` | The latest imports, for who may create records |
| POST | `/api/v1/purchase_order/_imports/{id}/_undo` | Take an import back while nobody changed its records: all or nothing |
| POST | `/api/v1/purchase_order/{id}/_restore` | Bring back a deleted Purchase Order record (needs delete permission) |
| GET | `/api/v1/purchase_order` | List Purchase Order records |
| POST | `/api/v1/purchase_order` | Create a Purchase Order record |
| GET | `/api/v1/purchase_order/{id}` | Get a Purchase Order record |
| PATCH | `/api/v1/purchase_order/{id}` | Update a Purchase Order record (needs its version) |
| DELETE | `/api/v1/purchase_order/{id}` | Delete a Purchase Order record (it can be restored) |
| GET | `/api/v1/purchase_order/{id}/history` | Change history of a Purchase Order record, newest first |
| POST | `/api/v1/purchase_order/_pdf` | Several Purchase Order records as one PDF |
| GET | `/api/v1/purchase_order/{id}/pdf` | A Purchase Order record as PDF |
| GET | `/api/v1/purchase_order/{id}/pdf/{view}` | A Purchase Order record as PDF in a print view |
| GET | `/api/v1/purchase_order/{id}/_transitions` | Transitions of a Purchase Order record from its current status, with blockers |
| POST | `/api/v1/purchase_order/{id}/_transition/{name}` | Run a workflow transition on a Purchase Order record (needs its version) |
| POST | `/api/v1/purchase_order/{id}/_amend` | Replace a Purchase Order record in approved, sent, received with a corrected one (needs its version) |
| GET | `/api/v1/purchase_order/{id}/_comments` | Comments on a Purchase Order record, oldest first |
| POST | `/api/v1/purchase_order/{id}/_comments` | Comment on a Purchase Order record (read permission) |
| PATCH | `/api/v1/purchase_order/{id}/_comments/{comment}` | Edit an own comment |
| DELETE | `/api/v1/purchase_order/{id}/_comments/{comment}` | Delete an own comment (any, with delete permission on the record) |
| GET | `/api/v1/purchase_order/{id}/_assignments` | Assignments of a Purchase Order record, open first |
| POST | `/api/v1/purchase_order/{id}/_assignments` | Assign a Purchase Order record to a member (update permission) |
| PATCH | `/api/v1/purchase_order/{id}/_assignments/{assignment}` | Change the due date (update permission) or mark done (also the assignee) |
| DELETE | `/api/v1/purchase_order/{id}/_assignments/{assignment}` | Remove an assignment (update permission) |
| GET | `/api/v1/purchase_order/_timeline` | Recent activity of the Purchase Order records the caller may read |
| GET | `/api/v1/purchase_order/{id}/_timeline` | Activity of a Purchase Order record: changes, transitions, comments, assignments |
| GET | `/api/v1/purchase_request/_aggregate` | Count and sum Purchase Request records, optionally per group |
| GET | `/api/v1/purchase_request/_deleted` | List deleted Purchase Request records, last deleted first (needs delete permission) |
| GET | `/api/v1/purchase_request/_repeats` | The Purchase Request records that come back, soonest first |
| GET | `/api/v1/purchase_request/{id}/_repeat` | The rhythm of a Purchase Request record, or null |
| PUT | `/api/v1/purchase_request/{id}/_repeat` | Make a Purchase Request record come back (create permission, a signed-in person) |
| DELETE | `/api/v1/purchase_request/{id}/_repeat` | End the rhythm; what it made stays |
| POST | `/api/v1/purchase_request/_import` | Create or change Purchase Request records from CSV or Excel: all rows or none |
| GET | `/api/v1/purchase_request/_imports` | The latest imports, for who may create records |
| POST | `/api/v1/purchase_request/_imports/{id}/_undo` | Take an import back while nobody changed its records: all or nothing |
| POST | `/api/v1/purchase_request/{id}/files/{field}` | Put a file on a Purchase Request record |
| GET | `/api/v1/purchase_request/{id}/files/{field}` | The file of a field for one file |
| DELETE | `/api/v1/purchase_request/{id}/files/{field}` | Take the file of a field for one file away |
| GET | `/api/v1/purchase_request/{id}/files/{field}/{file}` | One of the files of a field |
| DELETE | `/api/v1/purchase_request/{id}/files/{field}/{file}` | Take one of the files away |
| PUT | `/api/v1/purchase_request/{id}/files/{field}/{file}/small` | Give a picture its small version |
| POST | `/api/v1/purchase_request/{id}/_restore` | Bring back a deleted Purchase Request record (needs delete permission) |
| GET | `/api/v1/purchase_request` | List Purchase Request records |
| POST | `/api/v1/purchase_request` | Create a Purchase Request record |
| GET | `/api/v1/purchase_request/{id}` | Get a Purchase Request record |
| PATCH | `/api/v1/purchase_request/{id}` | Update a Purchase Request record (needs its version) |
| DELETE | `/api/v1/purchase_request/{id}` | Delete a Purchase Request record (it can be restored) |
| GET | `/api/v1/purchase_request/{id}/history` | Change history of a Purchase Request record, newest first |
| POST | `/api/v1/purchase_request/_pdf` | Several Purchase Request records as one PDF |
| GET | `/api/v1/purchase_request/{id}/pdf` | A Purchase Request record as PDF |
| GET | `/api/v1/purchase_request/{id}/_transitions` | Transitions of a Purchase Request record from its current status, with blockers |
| POST | `/api/v1/purchase_request/{id}/_transition/{name}` | Run a workflow transition on a Purchase Request record (needs its version) |
| GET | `/api/v1/purchase_request/{id}/_comments` | Comments on a Purchase Request record, oldest first |
| POST | `/api/v1/purchase_request/{id}/_comments` | Comment on a Purchase Request record (read permission) |
| PATCH | `/api/v1/purchase_request/{id}/_comments/{comment}` | Edit an own comment |
| DELETE | `/api/v1/purchase_request/{id}/_comments/{comment}` | Delete an own comment (any, with delete permission on the record) |
| GET | `/api/v1/purchase_request/{id}/_assignments` | Assignments of a Purchase Request record, open first |
| POST | `/api/v1/purchase_request/{id}/_assignments` | Assign a Purchase Request record to a member (update permission) |
| PATCH | `/api/v1/purchase_request/{id}/_assignments/{assignment}` | Change the due date (update permission) or mark done (also the assignee) |
| DELETE | `/api/v1/purchase_request/{id}/_assignments/{assignment}` | Remove an assignment (update permission) |
| GET | `/api/v1/purchase_request/_timeline` | Recent activity of the Purchase Request records the caller may read |
| GET | `/api/v1/purchase_request/{id}/_timeline` | Activity of a Purchase Request record: changes, transitions, comments, assignments |
| GET | `/api/v1/supplier/_aggregate` | Count and sum Supplier records, optionally per group |
| GET | `/api/v1/supplier/_deleted` | List deleted Supplier records, last deleted first (needs delete permission) |
| POST | `/api/v1/supplier/_import` | Create or change Supplier records from CSV or Excel: all rows or none |
| GET | `/api/v1/supplier/_imports` | The latest imports, for who may create records |
| POST | `/api/v1/supplier/_imports/{id}/_undo` | Take an import back while nobody changed its records: all or nothing |
| POST | `/api/v1/supplier/{id}/_restore` | Bring back a deleted Supplier record (needs delete permission) |
| GET | `/api/v1/supplier` | List Supplier records |
| POST | `/api/v1/supplier` | Create a Supplier record |
| GET | `/api/v1/supplier/{id}` | Get a Supplier record |
| PATCH | `/api/v1/supplier/{id}` | Update a Supplier record (needs its version) |
| DELETE | `/api/v1/supplier/{id}` | Delete a Supplier record (it can be restored) |
| GET | `/api/v1/supplier/{id}/history` | Change history of a Supplier record, newest first |
| POST | `/api/v1/supplier/_pdf` | Several Supplier records as one PDF |
| GET | `/api/v1/supplier/{id}/pdf` | A Supplier record as PDF |
| GET | `/api/v1/supplier/{id}/_comments` | Comments on a Supplier record, oldest first |
| POST | `/api/v1/supplier/{id}/_comments` | Comment on a Supplier record (read permission) |
| PATCH | `/api/v1/supplier/{id}/_comments/{comment}` | Edit an own comment |
| DELETE | `/api/v1/supplier/{id}/_comments/{comment}` | Delete an own comment (any, with delete permission on the record) |
| GET | `/api/v1/supplier/{id}/_assignments` | Assignments of a Supplier record, open first |
| POST | `/api/v1/supplier/{id}/_assignments` | Assign a Supplier record to a member (update permission) |
| PATCH | `/api/v1/supplier/{id}/_assignments/{assignment}` | Change the due date (update permission) or mark done (also the assignee) |
| DELETE | `/api/v1/supplier/{id}/_assignments/{assignment}` | Remove an assignment (update permission) |
| GET | `/api/v1/supplier/_timeline` | Recent activity of the Supplier records the caller may read |
| GET | `/api/v1/supplier/{id}/_timeline` | Activity of a Supplier record: changes, transitions, comments, assignments |
