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

## A device that sends figures

A meter that reports each hour needs an object, a role and a key; the routes are there once the object is:

```yaml
# objects/reading.yaml
object: reading
fields:
  device_ref: { type: text, required: true, unique: true } # the device's own name for it
  meter: { type: link, to: meter, required: true }
  hour: { type: datetime, required: true }
  energy: { type: decimal, scale: 3, min: 0, required: true }
permissions: { office: [read], gateway: [create, read, update] }
```

```bash
specdesk admin integration add <tenant-id> gateway-1 --roles gateway --write reading --read meter --rate 120
curl -X POST "$API/reading/_import?upsert=device_ref" -H "Authorization: Bearer $KEY" \
  -H 'content-type: text/csv' --data-binary $'device_ref,meter,hour,energy\nM1/2027-01-02T09,M1,2027-01-02T06:00:00Z,20.900\n'
```

- `upsert` names a unique field: sent again, the same hour changes nothing, and a corrected figure replaces the old one.
- A row with a mistake writes none of the rows, and the answer is still `200`: look at `ok`, and at `issues` for the line.
  `dry_run=true` only checks.
- One record at a time is `POST /reading` with JSON; a second one for the hour is refused with `409`.
- The other way, the device asks for what waits, `GET /command?status=waiting`, and says when it is done with a step:
  `POST /command/<id>/_transition/confirm` with the `version` it read.
- Values of every few seconds are [signals](signals.md): only the newest is kept.

A parameter a route does not know is refused (`400 AP010`) and nothing is done; so is `dry_run=maybe`. Yes and no are `true` and
`false`, or `1` and `0`.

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
