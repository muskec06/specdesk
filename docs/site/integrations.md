# API keys for integrations

An outside system (an ERP, a shop, a script) gets a key of its own instead of a person's.
It has its own roles, may be limited to a few objects, and is seen in record history under
its name.

```bash
specdesk admin integration add <tenant-id> erp-sync --roles buyer \
  --read purchase_order,item --write supplier [--days 365]
```

The key is printed once (`sdk_…`); send it as `Authorization: Bearer sdk_…`. Without
`--read`/`--write` the key may do what its roles allow. With them it may only read the
`--read` and `--write` objects and only change the `--write` objects, inside what its roles
allow; anything else is refused with 403 PE002. A key that may not change an object cannot
run its transitions either.

```bash
specdesk admin integration list <tenant-id>             # roles, limits, last use, request count
specdesk admin integration rotate <tenant-id> erp-sync  # new key, same rights; old one stops at once
specdesk admin integration revoke <tenant-id> erp-sync  # every key of it stops at once
```

The same goes for links: to fill a link the key needs `--read` on the object it points to.
Comments and assignments on a record count as changing it, so they need `--write`; live updates
and search tell the key only of its objects.

No API key, a person's own included, can make or revoke keys, change people, integrations or
report emails, or save in the studio (403 AU014). That takes a signed-in person, so a leaked key
is over once it is revoked.

Keys are checked on every request, so a revoked key fails with the next call (401 AU001).
Changes made with the key are recorded under the integration's name.

## Rate limits

Add `--rate <n>` to `integration add` to allow at most n requests a minute. Over the limit
the server answers 429 AU007 with a `retry-after` header (seconds until the next minute of
the key starts). A rotated key keeps the limit. Counting is in the server's memory, per
process.

```bash
specdesk admin integration add <tenant-id> shop --roles buyer --rate 120
```

## The integrations screen

Users with the `admin` role see **Integrations** in the side menu (`/admin/integrations`):
each integration with its roles, object limits, rate limit, last use and request count.
**New key** issues a key and shows it once on the screen; **Revoke** stops every key of the
integration. The stored secret is never shown. The same list is at
`GET /api/v1/_admin/integrations` and in `specdesk render --text /admin/integrations`.
