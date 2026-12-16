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

Keys are checked on every request, so a revoked key fails with the next call (401 AU001).
Changes made with the key are recorded under the integration's name.
