# Phase 11 / 01 — Email sender for the outbox (SMTP)

**Goal:** Notifications marked for email leave the outbox through SMTP, with retries and a dead-letter state.

**Tasks**
- A sender that drains `sd_core.outbox` email rows: `SMTP_URL` (smtp[s]://user:pass@host:port) and `MAIL_FROM` from the environment; off when unset (rows stay queued, a warning at start).
- Retries with backoff (max attempts, then `failed` with the last error); `specdesk admin outbox` lists and retries rows.
- Templates: subject = notification title, body = text + link to the record; i18n by the user's language.
- Tests against an in-process SMTP server (no outside account).

**Done when:** a transition with `notify` sends one mail to the in-process server in a test; failures retry and end as `failed`; docs page on email; push.

**Out of scope:** Incoming mail, HTML designs, bulk mailing.
