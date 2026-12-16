# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-11/05
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-16-faz-11-ara.md](reports/2026-12-16-faz-11-ara.md)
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
| [03b-integration-limits-ui](steps/faz-11/03b-integration-limits-ui.md) | done | 1d6e9b7 |
| [04-openrouter-baseline](steps/faz-11/04-openrouter-baseline.md) | done | 20ad61f |
| [05-phase-11-e2e-and-plan](steps/faz-11/05-phase-11-e2e-and-plan.md) | pending | |

## Latest handoff notes

### 04-openrouter-baseline — done (20ad61f)
- What: evals src/openrouter.ts (openRouterClient, Budget, CostCapReached, toWire), src/models-main.ts (pnpm evals:models), models.yaml; strict db_apply in harness.runCheck; cli mcp-data.ts pendingNote (check/spec_write/spec_patch)
- Next step uses: `pnpm evals:models [--model id] [--runs n] [--tag t] [task...]` (NODE_USE_ENV_PROXY=1 in the script); results/README.md tables
- Run: pnpm evals:models --model anthropic/claude-haiku-5.5 --runs 1 first-object
- Decision: D-143. Results: Haiku 13/36 → 19/36 after the pending note, DeepSeek 4/36, total cost ≈ $0.70
- Open: most failures are the call limit (set from Sonnet); SD002/SD036 errors by both models left as they are

### 03b-integration-limits-ui — done (1d6e9b7)
- What: server/integrations.ts (KeyRateLimiter, integrationRoutes, ADMIN_ROLE), ui app/integrations.tsx (IntegrationsPage), model/integrations.ts (integrationsView), text renderIntegrations
- Next step uses: AppSource.integrations/rotateIntegration/revokeIntegration; IssueOptions.rateLimit; resolveToken → rateLimit; API codes AU006, AU007; PL014
- Run: npx vitest run packages/server/src/auth.test.ts packages/ui/src/app/integrations.test.tsx
- Decision: D-142 (in-memory per-process limiter; admin role gates the screen); platform schema 6
- Open: integration users still appear in user pickers; render golden has no sample integration

### 03a-integration-keys — done (5238c08)
- What exists: core platform/integrations.ts (createIntegrations: add, list, rotate, revoke), service.ts IssueOptions.objects + resolveToken limits/use_count, data/permissions.ts checkLimits (PE002), records.ts may(); server passes ctx.limits; cli admin integration; docs/site/integrations.md.
- Next step uses: tokens.use_count/last_used_at and createIntegrations for the rate limit and the admin screen (03b).
- Run: pnpm vitest run packages/server/src/auth.test.ts -t integration
- Decision: D-141.
- Open: integration users also appear in user pickers (membersOf); rate limit and UI in 03b.

## Tried and dropped
- (none)
