# Phase 11 — history

Old handoff notes moved out of STATUS.md.

### 01-smtp-email — done (5678758)
- What exists: core notify/outbox.ts (drainOutbox, listOutbox, retryOutbox, queuedEmails, mailText; SendMail type); platform schema 3 (outbox status/attempts/next_attempt_at/last_error/link/lang); cli mail.ts (smtpSender, startMailer), config.ts SMTP_URL/MAIL_FROM (ServeConfig.mail), serve wires the email channel + mailer; admin outbox/outbox-retry; docs/site/email.md.
- Next step uses: the outbox queue and lease pattern for webhook deliveries (02): channel 'webhook' rows, drainOutbox-like loop with HMAC signing.
- Run: pnpm vitest run packages/cli/src/mail.test.ts packages/core/src/notify/outbox.test.ts
- Decision: D-139.
- Open: HTML mail and per-app sender address are out of scope; the demo stays without mail.

### 02-outgoing-webhooks — done (4b26f4a)
- What exists: spec app.webhooks (schema.ts, model WebhookDef, load.ts checkWebhooks WH001); core notify/webhook.ts (queueWebhooks, drainWebhooks, webhookSignature, isPrivateAddress), outbox.ts drainChannel + PermanentError, records.ts audit() queues events; cli mail.ts startLoop, serve webhook loop, config WEBHOOK_ALLOW_PRIVATE, admin webhooks; docs/site/webhooks.md.
- Next step uses: platform tokens (core platform issueToken, kind api_key) for per-integration keys (03).
- Run: pnpm vitest run packages/core/src/notify/webhook.test.ts
- Decision: D-140.
- Open: llms.txt at 4090/4096 bytes; webhook bodies are not trimmed to fields (out of scope).
