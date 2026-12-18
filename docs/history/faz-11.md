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

### 03a-integration-keys — done (5238c08)
- What exists: core platform/integrations.ts (createIntegrations: add, list, rotate, revoke), service.ts IssueOptions.objects + resolveToken limits/use_count, data/permissions.ts checkLimits (PE002), records.ts may(); server passes ctx.limits; cli admin integration; docs/site/integrations.md.
- Next step uses: tokens.use_count/last_used_at and createIntegrations for the rate limit and the admin screen (03b).
- Run: pnpm vitest run packages/server/src/auth.test.ts -t integration
- Decision: D-141.
- Open: integration users also appear in user pickers (membersOf); rate limit and UI in 03b.

## Phase 11 — Integrations

| Step | Status | Commit |
| --- | --- | --- |
| [01-smtp-email](steps/faz-11/01-smtp-email.md) | done | 5678758 |
| [02-outgoing-webhooks](steps/faz-11/02-outgoing-webhooks.md) | done | 4b26f4a |
| [03a-integration-keys](steps/faz-11/03a-integration-keys.md) | done | 5238c08 |
| [03b-integration-limits-ui](steps/faz-11/03b-integration-limits-ui.md) | done | 1d6e9b7 |
| [04-openrouter-baseline](steps/faz-11/04-openrouter-baseline.md) | done | 20ad61f |
| [05-phase-11-e2e-and-plan](steps/faz-11/05-phase-11-e2e-and-plan.md) | done | 2e4aadd |

### 03b-integration-limits-ui — done (1d6e9b7)
- What: server/integrations.ts (KeyRateLimiter, integrationRoutes, ADMIN_ROLE), ui app/integrations.tsx (IntegrationsPage), model/integrations.ts (integrationsView), text renderIntegrations
- Next step uses: AppSource.integrations/rotateIntegration/revokeIntegration; IssueOptions.rateLimit; resolveToken → rateLimit; API codes AU006, AU007; PL014
- Run: npx vitest run packages/server/src/auth.test.ts packages/ui/src/app/integrations.test.tsx
- Decision: D-142 (in-memory per-process limiter; admin role gates the screen); platform schema 6
- Open: integration users still appear in user pickers; render golden has no sample integration

### 04-openrouter-baseline — done (20ad61f)
- What: evals src/openrouter.ts (openRouterClient, Budget, CostCapReached, toWire), src/models-main.ts (pnpm evals:models), models.yaml; strict db_apply in harness.runCheck; cli mcp-data.ts pendingNote (check/spec_write/spec_patch)
- Next step uses: `pnpm evals:models [--model id] [--runs n] [--tag t] [task...]` (NODE_USE_ENV_PROXY=1 in the script); results/README.md tables
- Run: pnpm evals:models --model anthropic/claude-haiku-5.5 --runs 1 first-object
- Decision: D-143. Results: Haiku 13/36 → 19/36 after the pending note, DeepSeek 4/36, total cost ≈ $0.70
- Open: most failures are the call limit (set from Sonnet); SD002/SD036 errors by both models left as they are

### 05-phase-11-e2e-and-plan — done (2e4aadd)
- What: scripts/e2e-integrations.sh + deploy/e2e/integrations.yml (Mailpit, scripts/e2e-webhook-receiver.mjs) in nightly e2e; results/2026-12-16-sonnet-subagent-strict.jsonl (11/12); docs/steps/faz-12; phase-end report
- Next step uses: Phase 12 step files; compose override pattern for e2e services
- Run: docker compose build && scripts/e2e-integrations.sh (needs Docker Hub access)
- Decision: D-144. Phase 12 awaits approval (OIDC provider, backup target)
- Open: hook-rule Sonnet run did not migrate; `admin create-user` with a taken email prints a raw stack
