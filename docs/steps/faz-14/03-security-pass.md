# Phase 14 / 03 — Security pass

**Goal:** A focused review of the parts an attacker reaches first, with a test for every fix.

**Tasks**
- Review: sessions and cookies, OIDC flow, API keys and rate limits, webhooks (SSRF guard), file upload and download, CSV import, studio write routes, error bodies and logs (no secrets, no stack traces).
- Response headers: Content-Security-Policy for the UI, frame and referrer policy; checked in a test.
- `pnpm audit` in CI (fail on high), dependency license list checked against D-007.

**Done when:** findings fixed with tests or recorded with a reason; audit and license checks in CI; push.

**Out of scope:** An outside penetration test.
