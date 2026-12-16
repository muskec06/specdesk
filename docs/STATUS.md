# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-11/03a
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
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
| [03a-integration-keys](steps/faz-11/03a-integration-keys.md) | pending | |
| [03b-integration-limits-ui](steps/faz-11/03b-integration-limits-ui.md) | pending | |
| [04-openrouter-baseline](steps/faz-11/04-openrouter-baseline.md) | pending | |
| [05-phase-11-e2e-and-plan](steps/faz-11/05-phase-11-e2e-and-plan.md) | pending | |

## Latest handoff notes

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

### 06-phase-10-e2e-and-plan — done (5826301)
- What exists: eval rerun packages/evals/results/2026-12-16-sonnet-subagent.jsonl (36/36, median 7.6k) + README table; inventory rebuild (round 3, 4/4, 34 calls) in examples/inventory/README.md; spec VW011 (menu item twice); scaffold reports `menu: + <name>`; docs/steps/faz-11/01..05.
- Next step uses: core outbox (core/notify/notify.ts, sd_core.outbox, D-076) for 01 SMTP sender.
- Run: node packages/evals/dist/agent-cli.js prepare <task> <wd>
- Decision: D-138. Phase report: reports/2026-12-16-faz-10-faz-sonu.md.
- Open: the scorer runs db_apply itself (strict check in faz-11/04); dashboard-kpi slower (VW007 kpi+label); drill-down drops child-row/side filters.

## Tried and dropped
- (none)
