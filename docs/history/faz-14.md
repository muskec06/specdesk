# Phase 14 — history

Older handoff notes of Phase 14 (moved from STATUS.md).

### faz-14/01-release-notes — done (46e36cc)
- Has: CHANGELOG.md `## 0.2.0 — release candidate` (upgrade notes, breaking width→span, Phases 10-13, schema table); version 0.2.0 in packages/*/package.json; Dockerfile ARG VERSION + OCI labels; docs site brand shows VERSION (packages/docs build.ts); cli release.test.ts
- Next step uses: scripts/bench.mjs and ui-smoke.mjs numbers, packages/evals (Sonnet subagent runs), 0.1.0 baseline in docs/reports
- Run: npx vitest run packages/cli/src/release.test.ts
- Decision: D-168
- Open: CHANGELOG date to be set when the user approves the tag; 0.1.0 examples need only width→span (checked with this build)

### faz-14/02-acceptance-recheck — done (adbb099)
- Has: docs/reports/2026-12-18-faz-14-acceptance.md (bench 0.1.0 vs 0.2.0 rc, eval); evals results 2026-12-18-sonnet-subagent-0.2.jsonl + README section; cli mcp-write.ts spec_write `replace` guard, hook_write pending line
- Next step uses: server auth.ts, oidc.ts, limits, webhooks (SSRF guard), files routes, studio routes; app.ts headers
- Run: npx vitest run packages/cli/src/mcp-write.test.ts packages/cli/src/mcp-data.test.ts
- Decision: D-169
- Open: bundle 279.8/300 KB gzip; dashboard-kpi agent replaced a page section with spec_patch set (left as is, reported); MCP tools list 4.9 KB budget is full

### faz-14/03a-security-review — done (11591c8)
- Has: server app.ts `crossSiteWrite` (AU011 in the API onRequest hook), errors.ts HookError → generic AP501 message (+ errors.test.ts), core notify/webhook.ts isPrivateAddress (IPv6 hex/NAT64 forms); docs sign-in.md "Sessions and other sites"
- Reviewed, fine: cookie flags, token hashing (sha256) and scrypt passwords, request-id check, log serializers (no query, no body), CSV formula escape, file download (inline only for images/PDF, nosniff), studio role gate, OIDC safeNext
- Next step uses: app.ts response hooks (index.html headers at the uiDir static), scripts/ui-smoke.mjs for CSP violations, .github/workflows/ci.yml
- Run: npx vitest run packages/server/src/auth.test.ts packages/server/src/errors.test.ts
- Decision: D-170 (incl. accepted risks: DNS rebinding for webhooks, studio hook writes)
- Open: dashboard-kpi agent overwrite via spec_patch set (faz-14/02) not changed: the patch names the replaced path

### faz-14/03b-headers-and-audit — done (f15def2)
- Has: server app.ts `UI_CSP` + onSend hook (CSP and X-Frame-Options on HTML; nosniff, Referrer-Policy on all); ui-smoke/ui-visual fail on CSP console errors (axe via evaluate); scripts/licenses.mjs; ci.yml job `deps` (pnpm audit --prod --audit-level high, licenses); interim report 2026-12-19-faz-14-ara.md
- Next step uses: deploy/e2e/replicas.yml, scripts/e2e-replicas.sh, e2e-oidc-provider.mjs (to swap for Keycloak), server tracing.ts (jobs/outbox spans), metrics.ts
- Run: node scripts/licenses.mjs && pnpm audit --prod --audit-level high
- Decision: D-171
- Open: audit depends on the npm registry being up (a CI outage shows as red deps job)

## Phase 14 — Release 0.2

| Step | Status | Commit |
| --- | --- | --- |
| [01-release-notes](../steps/faz-14/01-release-notes.md) | done | 46e36cc |
| [02-acceptance-recheck](../steps/faz-14/02-acceptance-recheck.md) | done | adbb099 |
| [03a-security-review](../steps/faz-14/03a-security-review.md) | done | 11591c8 |
| [03b-headers-and-audit](../steps/faz-14/03b-headers-and-audit.md) | done | f15def2 |
| [04a-real-services](../steps/faz-14/04a-real-services.md) | done | cda6141 |
| [04b-trace-jobs-outbox](../steps/faz-14/04b-trace-jobs-outbox.md) | done | cb690f1 |
| [05-release-candidate](../steps/faz-14/05-release-candidate.md) | done | 774682a |
| [06-phase-14-close](../steps/faz-14/06-phase-14-close.md) | done | see log |

### faz-14/05-release-candidate — done (774682a)
- Has: .github/workflows/release.yml (build job = dry run on main/by hand and tag build; tag-only publish job), scripts/sbom.mjs (CycloneDX, in the image), scripts/e2e-release.sh (0.1.0 → 0.2.0 upgrade on fresh clones, quick start from nothing), docs/RELEASE.md (checklist, user decisions).
- Next step uses: docs/RELEASE.md decision table; release dry-run result in Actions.
- Run: scripts/e2e-release.sh (Docker; SPECDESK_BUILD_CA behind a proxy)
- Decision: D-174.
- Open: publishing waits for the user's answers (license, registry, npm, docs hosting, tag). CLI tarball is linux-x64 only (native bindings).

### faz-14/04b-trace-jobs-outbox — done (cb690f1)
- Has: core db/trace.ts (`Trace`), runner + drainChannel `trace` option, WebhookOptions.traceparent; server Tracer.trace / traceparent(); serve wires them with tracer.wrapDb.
- Next step uses: spans `job <name>`, `send email|webhook`; e2e-services.sh checks `job sd:backup` in Jaeger.
- Run: npx vitest run packages/server/src/tracing.test.ts; scripts/e2e-services.sh (Docker)
- Decision: D-173 (core stays tracer-free; one span per job run / send).
- Open: none.

### faz-14/04a-real-services — done (cda6141)
- Has: deploy/e2e/services.yml (keycloak 26 start-dev + realm import, prometheus 3, jaeger 1.64), keycloak-realm.json, prometheus.yml; scripts/e2e-services.sh (nightly e2e job) + scripts/e2e-sso.mjs (Playwright, host rule keycloak→127.0.0.1); docs sign-in.md, deploy.md
- Next step uses: server tracing.ts (Tracer.start/enter/end, wrapDb), core jobs/runner.ts (runSystem, scheduled), core notify/outbox drain + webhook.ts (headers), e2e-services.sh Jaeger check (check_traces)
- Run: scripts/e2e-services.sh (after dockerd and docker build -t specdesk:dev)
- Decision: D-172
- Open: otel/opentelemetry-collector image did not start here (binary wants a missing loader); Jaeger used instead

### faz-14/06-phase-14-close — done (see log)
- Has: docs/reports/2026-12-19-faz-14-faz-sonu.md; docs/steps/faz-15/01..06; PROJECT.md roadmap Phase 15; D-175
- Next step uses: core platform/schema.ts (PLATFORM_SCHEMA_VERSION 7 → 8), data/audit.ts, notify (inbox, outbox), server routes, ui record form
- Run: pnpm test
- Decision: D-175 (Phase 15 = collaboration; alternatives listed in PROJECT.md)
- Open: release decisions (docs/RELEASE.md) still with the user
