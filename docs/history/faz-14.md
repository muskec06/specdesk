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
