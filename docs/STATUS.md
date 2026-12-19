# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-14/04b
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-19-faz-14-ara.md](reports/2026-12-19-faz-14-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13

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
| 12 | UI flexibility | done |
| 13 | Production hardening | done |
| 14 | Release 0.2 | active |

## Phase 14 — Release 0.2

| Step | Status | Commit |
| --- | --- | --- |
| [01-release-notes](steps/faz-14/01-release-notes.md) | done | 46e36cc |
| [02-acceptance-recheck](steps/faz-14/02-acceptance-recheck.md) | done | adbb099 |
| [03a-security-review](steps/faz-14/03a-security-review.md) | done | 11591c8 |
| [03b-headers-and-audit](steps/faz-14/03b-headers-and-audit.md) | done | f15def2 |
| [04a-real-services](steps/faz-14/04a-real-services.md) | done | cda6141 |
| [04b-trace-jobs-outbox](steps/faz-14/04b-trace-jobs-outbox.md) | pending | |
| [05-release-candidate](steps/faz-14/05-release-candidate.md) | pending | |
| [06-phase-14-close](steps/faz-14/06-phase-14-close.md) | pending | |

## Latest handoff notes

### faz-14/04a-real-services — done (cda6141)
- Has: deploy/e2e/services.yml (keycloak 26 start-dev + realm import, prometheus 3, jaeger 1.64), keycloak-realm.json, prometheus.yml; scripts/e2e-services.sh (nightly e2e job) + scripts/e2e-sso.mjs (Playwright, host rule keycloak→127.0.0.1); docs sign-in.md, deploy.md
- Next step uses: server tracing.ts (Tracer.start/enter/end, wrapDb), core jobs/runner.ts (runSystem, scheduled), core notify/outbox drain + webhook.ts (headers), e2e-services.sh Jaeger check (check_traces)
- Run: scripts/e2e-services.sh (after dockerd and docker build -t specdesk:dev)
- Decision: D-172
- Open: otel/opentelemetry-collector image did not start here (binary wants a missing loader); Jaeger used instead

### faz-14/03b-headers-and-audit — done (f15def2)
- Has: server app.ts `UI_CSP` + onSend hook (CSP and X-Frame-Options on HTML; nosniff, Referrer-Policy on all); ui-smoke/ui-visual fail on CSP console errors (axe via evaluate); scripts/licenses.mjs; ci.yml job `deps` (pnpm audit --prod --audit-level high, licenses); interim report 2026-12-19-faz-14-ara.md
- Next step uses: deploy/e2e/replicas.yml, scripts/e2e-replicas.sh, e2e-oidc-provider.mjs (to swap for Keycloak), server tracing.ts (jobs/outbox spans), metrics.ts
- Run: node scripts/licenses.mjs && pnpm audit --prod --audit-level high
- Decision: D-171
- Open: audit depends on the npm registry being up (a CI outage shows as red deps job)

### faz-14/03a-security-review — done (11591c8)
- Has: server app.ts `crossSiteWrite` (AU011 in the API onRequest hook), errors.ts HookError → generic AP501 message (+ errors.test.ts), core notify/webhook.ts isPrivateAddress (IPv6 hex/NAT64 forms); docs sign-in.md "Sessions and other sites"
- Reviewed, fine: cookie flags, token hashing (sha256) and scrypt passwords, request-id check, log serializers (no query, no body), CSV formula escape, file download (inline only for images/PDF, nosniff), studio role gate, OIDC safeNext
- Next step uses: app.ts response hooks (index.html headers at the uiDir static), scripts/ui-smoke.mjs for CSP violations, .github/workflows/ci.yml
- Run: npx vitest run packages/server/src/auth.test.ts packages/server/src/errors.test.ts
- Decision: D-170 (incl. accepted risks: DNS rebinding for webhooks, studio hook writes)
- Open: dashboard-kpi agent overwrite via spec_patch set (faz-14/02) not changed: the patch names the replaced path

## Tried and dropped
- (none)
