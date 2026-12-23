# Webhooks

A webhook tells another system that a record changed: specdesk POSTs a signed JSON body to
its URL. Webhooks are declared in `app.yaml`:

```yaml
webhooks:
  erp_sync:
    url: ${ERP_WEBHOOK_URL}/purchase-orders   # ${NAME} comes from the environment
    on: [purchase_order.approve, supplier.insert]
    secret_env: ERP_WEBHOOK_SECRET            # optional; signs each request
```

`on` lists `<object>.insert`, `.update`, `.delete`, `.restore` or `.<transition>`; a transition sends
only its own event, not `update`. `specdesk check` reports unknown objects and events (WH001).

## The request

```http
POST /purchase-orders
content-type: application/json
x-specdesk-event: purchase_order.approve
x-specdesk-delivery: 01a27e6d-…          # the same on every retry
x-specdesk-timestamp: 1797408000
x-specdesk-signature: sha256=5d1c…
traceparent: 00-4bf9…-00f0…-01           # only with tracing on (see Deploy)

{"id":"01a27e6d-…","event":"purchase_order.approve","app":"purchasing","tenant":"…",
 "object":"purchase_order","record_id":"…","version":3,"record":{…}}
```

`record` is the record after the change with every field, also those with `read` roles (null for
`delete`). The signature is the
HMAC-SHA256 of `<timestamp>.<body>` with the secret, in hex. A receiver recomputes it,
compares in constant time and rejects old timestamps:

```js
const expected = 'sha256=' + createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
```

## Delivery

The event is queued in the same transaction as the change, so it is sent only if the change
is saved. Every serve process sends due events about every 10 seconds. Any status other than
2xx (or no answer within 10 s) is retried after 1, 2, 4, 8 minutes; after 5 attempts the
delivery is `failed`. A URL that resolves to a private or loopback address fails at once
unless `WEBHOOK_ALLOW_PRIVATE=true`; redirects are not followed.

```bash
specdesk admin webhooks --status failed --pglite data/app   # last response or error
specdesk admin outbox-retry failed --pglite data/app        # or one delivery id
```
