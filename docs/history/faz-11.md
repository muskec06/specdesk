# Phase 11 — history

Old handoff notes moved out of STATUS.md.

### 01-smtp-email — done (5678758)
- What exists: core notify/outbox.ts (drainOutbox, listOutbox, retryOutbox, queuedEmails, mailText; SendMail type); platform schema 3 (outbox status/attempts/next_attempt_at/last_error/link/lang); cli mail.ts (smtpSender, startMailer), config.ts SMTP_URL/MAIL_FROM (ServeConfig.mail), serve wires the email channel + mailer; admin outbox/outbox-retry; docs/site/email.md.
- Next step uses: the outbox queue and lease pattern for webhook deliveries (02): channel 'webhook' rows, drainOutbox-like loop with HMAC signing.
- Run: pnpm vitest run packages/cli/src/mail.test.ts packages/core/src/notify/outbox.test.ts
- Decision: D-139.
- Open: HTML mail and per-app sender address are out of scope; the demo stays without mail.
