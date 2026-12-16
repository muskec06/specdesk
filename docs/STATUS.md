# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-11/03b
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-16-faz-10-faz-sonu.md](reports/2026-12-16-faz-10-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | done |
| 4 | View language (kanban, master-detail, dashboard, custom page) | done |
| 5 | Business logic (hooks, workflow, computed fields) | done |
| 6 | Agent tooling (MCP, scaffold, eval) | done |
| 7 | Low-code studio | done |
| 8 | Reports, print, files, i18n | done |
| 9 | Productization (Docker, docs, demo, packages) | done |
| 10 | Spec language v2 | done |
| 11 | Integrations | active |

## Phase 11 — Integrations

| Step | Status | Commit |
| --- | --- | --- |
| [01-smtp-email](steps/faz-11/01-smtp-email.md) | done | 5678758 |
| [02-outgoing-webhooks](steps/faz-11/02-outgoing-webhooks.md) | done | 4b26f4a |
| [03a-integration-keys](steps/faz-11/03a-integration-keys.md) | done | 5238c08 |
| [03b-integration-limits-ui](steps/faz-11/03b-integration-limits-ui.md) | pending | |
| [04-openrouter-baseline](steps/faz-11/04-openrouter-baseline.md) | pending | |
| [05-phase-11-e2e-and-plan](steps/faz-11/05-phase-11-e2e-and-plan.md) | pending | |

## Latest handoff notes

### 03a-integration-keys — done (5238c08)
- What exists: core platform/integrations.ts (createIntegrations: add, list, rotate, revoke), service.ts IssueOptions.objects + resolveToken limits/use_count, data/permissions.ts checkLimits (PE002), records.ts may(); server passes ctx.limits; cli admin integration; docs/site/integrations.md.
- Next step uses: tokens.use_count/last_used_at and createIntegrations for the rate limit and the admin screen (03b).
- Run: pnpm vitest run packages/server/src/auth.test.ts -t integration
- Decision: D-141.
- Open: integration users also appear in user pickers (membersOf); rate limit and UI in 03b.

### 02-outgoing-webhooks — done (4b26f4a)
- What exists: spec app.webhooks (schema.ts, model WebhookDef, load.ts checkWebhooks WH001); core notify/webhook.ts (queueWebhooks, drainWebhooks, webhookSignature, isPrivateAddress), outbox.ts drainChannel + PermanentError, records.ts audit() queues events; cli mail.ts startLoop, serve webhook loop, config WEBHOOK_ALLOW_PRIVATE, admin webhooks; docs/site/webhooks.md.
- Next step uses: platform tokens (core platform issueToken, kind api_key) for per-integration keys (03).
- Run: pnpm vitest run packages/core/src/notify/webhook.test.ts
- Decision: D-140.
- Open: llms.txt at 4090/4096 bytes; webhook bodies are not trimmed to fields (out of scope).

### 01-smtp-email — done (5678758)
- What exists: core notify/outbox.ts (drainOutbox, listOutbox, retryOutbox, queuedEmails, mailText; SendMail type); platform schema 3 (outbox status/attempts/next_attempt_at/last_error/link/lang); cli mail.ts (smtpSender, startMailer), config.ts SMTP_URL/MAIL_FROM (ServeConfig.mail), serve wires the email channel + mailer; admin outbox/outbox-retry; docs/site/email.md.
- Next step uses: the outbox queue and lease pattern for webhook deliveries (02): channel 'webhook' rows, drainOutbox-like loop with HMAC signing.
- Run: pnpm vitest run packages/cli/src/mail.test.ts packages/core/src/notify/outbox.test.ts
- Decision: D-139.
- Open: HTML mail and per-app sender address are out of scope; the demo stays without mail.

## Tried and dropped
- (none)
