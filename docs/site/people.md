# People

Someone with the `admin` role adds colleagues and gives them roles without a shell. `admin init`
gives that role to the first user.

## The people screen

**People** in the side menu (`/admin/people`) lists everyone with roles, status and last use:

- **Add person:** email, name and one or more roles. The person gets a link to choose a password.
- **Roles:** change what a person may do; it holds from their next request.
- **More (…):** a new link, the history of the person, deactivate or activate.

`specdesk render --text /admin/people` prints the screen. In a [demo](demo.md) it is off.

## Password links

Nobody types a password for somebody else. A new person gets a link to choose one:

- With `SMTP_URL` and `PUBLIC_URL` set ([Email](email.md)), it is **emailed**.
- Otherwise the admin sees it **once**, to copy and hand over. Whoever has the link can choose the
  password, so use a channel you trust.

An invitation works for 7 days, a new link for someone who has a password for 24 hours, each
only once. Using it ends the person's other sessions; their API keys stay. When links are emailed,
the sign-in page also has **Forgot password?**: it sends a link for one hour, and says the same
whether or not the account exists.
In an app with more than one language the admin chooses the one of the new person: the invitation, the screens and notices
are in it until they choose another. `specdesk admin create-user` and `add-member` take `--lang tr`.

`specdesk admin invite my-app ada@example.com --roles buyer --lang tr` does the same at the database: it prints the link, or has it
emailed when `SMTP_URL` and `PUBLIC_URL` are set.

Nobody makes a link for themselves: **Change password** on the account page asks for the old one.
A password has 10 to 200 characters. The database keeps a hash of each link, not the link.

Adding people, changing roles, links, sign-in rules, resetting a second step and new keys need a
sign-in of the last ten minutes. Later the app asks for the password (and the code of the second step)
once more, so that a screen left open gives nobody a way in. Over the API these answer `AU018` until
`POST /api/v1/_auth/confirm`. Whoever signs in with a provider signs out and in again.

With `PASSWORD_LOGIN=false` there are no links: people sign in with the
[identity provider](sign-in.md).

## Deactivating

A deactivated person is signed out at once, their API keys are revoked and they are gone from user
pickers; what they did keeps their name. Activating them again lets them sign in as before, without
the old keys. The last admin who can sign in cannot be deactivated or lose the role (`PL030`).

## Good to know

- An admin can give any role, their own included, and make a link for anyone in the tenant. Treat
  the role as full access.
- An account that also belongs to another tenant on the same server is protected: its admin here
  decides about roles and access here only, and gets no link for it (`PL029`). The operator adds
  such an account with `specdesk admin add-member ... --shared`, after its owner has confirmed that
  the account is theirs and set a new password: the other tenant's admin may have made it.
- With `--studio`, whoever has the studio role in any tenant changes the app for all tenants of the
  server. Leave it off where companies share one.
- Not covered: provisioning from a directory (SCIM).

## Your organisation

**Organisation** in the side menu (`/admin/organisation`) holds its name, address, tax number, phone,
email, website and logo. Every member can read them; only a signed-in admin changes them, and the
audit log keeps who did.

- **Prints and PDFs** carry the name, address and logo at the top and the rest at the foot of each
  page. Once somebody saves the page, these details stand in for `company` of app.yaml as a whole.
  The footer of a print view can name them: `footer: 'Tax number {company.tax_no}'` (also `name`,
  `address`, `phone`, `email`, `website`).
- **Emails** end with the name and contact; those with a table also show the logo.
- **The menu** shows the name, and the logo where the app has none of its own.

The logo is a PNG or JPEG of 512 KB at most; its bytes decide, not its name. One installation can
serve several organisations: each has its own details.

## Over the API

```bash
curl -X POST https://erp.example.com/api/v1/_admin/people \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"email": "sam@example.com", "full_name": "Sam Staff", "roles": ["buyer"]}'
```

`TOKEN` is the token of a sign-in (`POST /api/v1/_auth/login`). An API key can read the list but
changes nobody (`AU014`): a leaked key must not make itself an account.

| Request | What it does |
| --- | --- |
| `GET /_admin/people` | everyone with roles, status (`invited`, `active`, `deactivated`) and last use; `roles` lists what can be given |
| `POST /_admin/people` | adds a person, with `"lang": "tr"` in that language from the invitation on; `link` says `sent`, or holds the `path` to put behind your address |
| `PATCH /_admin/people/<id>` | `{"roles": [...]}` or `{"active": false}` |
| `POST /_admin/people/<id>/link` | a new password link; older ones stop working |
| `GET /_admin/people/<id>/history` | who changed what, and when |
| `GET`, `PATCH /_organisation` | the details of the organisation; send the ones to change |
| `PUT`, `DELETE /_organisation/logo` | the logo, its bytes as the body |

## Personal data

Somebody may ask what is stored about them ([Data protection](privacy.md) lists every place). **Personal data** in the side menu (`/admin/personal`, for
admins who are signed in) searches a name, an email address or a phone number, also as part of a
word, in

- the fields the spec marks with `personal: true` (on a table field: all fields of its rows), in
  records, deleted records and old values of the history,
- comments, sent emails and accounts.

Pick the hits that are about the person: others with a similar name are found too. **Take out** saves
the picked records with their rows and history, the comments that name the person, the emails of the
record and the accounts as one JSON file. Files are named in it, not included. Read it before you pass
it on, as a record can name others too. The audit log notes who took out how many records, not about
whom.

### Erase somebody

**Erase** in the same place removes the person from the picked records. It first tells what will go and
asks you to type the words again; it cannot be undone. What goes:

- the marked fields of the record when one of them names the person, and of the rows that name them.
  They become empty; a required field gets a value that fits: `[erased]`, an address at
  `erased.invalid`, 1900-01-01, the first option, 0 or the nearest number allowed,
- the old values of these fields in the history, and the files in marked attachment fields,
- comments, sent emails and notifications of the record that hold the words or one of the erased
  texts, emails and webhook calls about it (one still waiting is not sent), and what proposals held;
  open proposals are turned down,
- an email of a print of the record that still waits or did not go, whatever its text says: its PDF
  shows the person,
- files with everything of the organisation that admins had made: make a new one.

What stays: the record with its number, amounts and other fields, texts in fields that are not marked,
required links to other records (erase those records too), the account of the person (**People**),
saved filters, and copies in other programs. Erasing works on closed and deleted records as well and
runs no hooks. A webhook that listens to `update` gets the new state. The history shows who erased
which fields, without the values.

**Backups made before still hold the person.** After restoring one, erase the person again; decide how
long you keep backups.

`specdesk check` warns (SD052) when a computed or fetched field or the record name copies a marked
field and is not marked itself.

### Keeping times

`keep` in an object file says how long its records are kept, counted from one of their dates:

```yaml
keep: { after: resolved_at, for: 2 years, then: erase, where: status=closed }
```

- `after`: a date or datetime field, or `created_at`. A record without that date stays.
- `for`: `90 days`, `18 months`, `10 years`. The day is that of the app's clock (`timezone`).
- `then`: `erase` empties the marked fields as **Erase** does, whoever they name, and leaves the rest;
  `delete` removes the record for good with its files, comments, emails and the values in its history.
- `where` (optional): only these records, as in a row rule.

**Nothing goes until an admin turns it on.** **Personal data** lists the keeping times of the app: how
many records are past their time, how many follow within 30 days, and the first of them. After **Turn
on** the server works every night at 03:10 UTC, in small steps. When the app changes the rule, it stops
until an admin has looked again. The history notes who turned it on or off. For the operator,
`specdesk admin keeping <app-dir>` prints the same list for every organisation; with `on <object> --user <admin> --apply`
it [turns one on](deploy.md#setting-up-by-commands).

- Closed (locked) and deleted records go like the others; no hooks run.
- A record that another record links to is not deleted; it stays, marked in the list, until the last
  link is gone. When both are due, both go in the same night.
- Of a deleted record the history keeps that it was there and when it went, without values. A webhook
  that listens to `delete` is called; for an erased record, `update`.
- An erased record that somebody changes later is erased again the next night.
- Backups made before still hold the records. Records cannot be held back one by one; turn the rule
  off, or leave them out with `where`.

API keys, and so agents, cannot search, take out or erase personal data, nor turn keeping times on. Which fields are personal is the
decision of whoever builds the app; specdesk gives no legal advice.
