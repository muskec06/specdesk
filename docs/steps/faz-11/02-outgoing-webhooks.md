# Phase 11 / 02 — Outgoing webhooks

**Goal:** An app can call other systems when records change, without hook code.

**Tasks**
- Spec: app.yaml `webhooks: {<name>: {url, on: [<object>.insert|update|delete|<transition>], secret_env}}`; checks and codes.
- Delivery through the outbox: JSON body (event, object, id, version, record), HMAC-SHA256 signature header, retries with backoff, `failed` after the last attempt.
- `specdesk admin webhooks` (list, retry, last responses); URLs only http(s), no private addresses unless allowed in config.
- Tests with an in-process HTTP receiver.

**Done when:** purchasing posts an approved order to a test receiver with a valid signature; retries proven; push.

**Out of scope:** Incoming webhooks, transformations of the body.
