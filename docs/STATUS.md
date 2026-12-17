# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-12/01
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-16-faz-11-faz-sonu.md](reports/2026-12-16-faz-11-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11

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
| 11 | Integrations | done |
| 12 | UI flexibility | active |
| 13 | Production hardening | planned |

## Phase 12 — UI flexibility

| Step | Status | Commit |
| --- | --- | --- |
| [01-app-theme](steps/faz-12/01-app-theme.md) | pending | |
| [02-page-layout](steps/faz-12/02-page-layout.md) | pending | |
| [03-more-blocks](steps/faz-12/03-more-blocks.md) | pending | |
| [04-custom-components](steps/faz-12/04-custom-components.md) | pending | |
| [05-visual-polish](steps/faz-12/05-visual-polish.md) | pending | |
| [06-phase-12-e2e-and-plan](steps/faz-12/06-phase-12-e2e-and-plan.md) | pending | |

Phase 13 — Production hardening is planned in steps/faz-13 (OIDC, scheduled backups,
metrics, several processes, upgrade path); it needs the OIDC and backup-target answers.

## Latest handoff notes

### 05-phase-11-e2e-and-plan — done (2e4aadd)
- What: scripts/e2e-integrations.sh + deploy/e2e/integrations.yml (Mailpit, scripts/e2e-webhook-receiver.mjs) in nightly e2e; results/2026-12-16-sonnet-subagent-strict.jsonl (11/12); docs/steps/faz-12; phase-end report
- Next step uses: Phase 12 step files; compose override pattern for e2e services
- Run: docker compose build && scripts/e2e-integrations.sh (needs Docker Hub access)
- Decision: D-144. Phase 12 awaits approval (OIDC provider, backup target)
- Open: hook-rule Sonnet run did not migrate; `admin create-user` with a taken email prints a raw stack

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

## Tried and dropped
- (none)
