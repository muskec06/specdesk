# People

Someone with the `admin` role adds colleagues and gives them roles without a shell. `admin init`
gives that role to the first user. For now this is an API; the screen follows.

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
| `POST /_admin/people` | adds a person: `email`, `full_name`, `roles` |
| `PATCH /_admin/people/<id>` | `{"roles": [...]}` or `{"active": false}` |
| `POST /_admin/people/<id>/link` | a new password link; older ones stop working |
| `GET /_admin/people/<id>/history` | who changed what, and when |

## Password links

Nobody types a password for somebody else. A new person gets a link to choose one:

- With `SMTP_URL` and `PUBLIC_URL` set, it is **emailed**; the answer only says `"sent": true`.
- Otherwise the answer holds its `path` **once** (`/set-password#sdl_…`). Put your address in
  front and hand it over yourself. Whoever has the link can choose the password, so use a channel
  you trust.

An invitation works for 7 days, a new link for someone who has a password for 24 hours, each
only once. Using it ends the person's other sessions; their API keys stay. `POST /_auth/forgot`
with an `email` sends a link for one hour, and answers the same whether or not the account exists.
A password has 10 to 200 characters. The database keeps a hash of each link, not the link.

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
  such an account with `specdesk admin add-member`.
- Not covered: provisioning from a directory (SCIM).
