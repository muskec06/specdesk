# Phase 14 / 03a — Security review and fixes

**Goal:** A focused review of the parts an attacker reaches first, with a test for every fix.

**Tasks**
- Review: sessions and cookies, OIDC flow, API keys and rate limits, webhooks (SSRF guard), file upload and download, CSV import and export, studio write routes, error bodies and logs (no secrets, no stack traces).
- Fix what the review finds, each with a test; record the rest with a reason.

**Done when:** findings fixed with tests or recorded in the handoff note; push.

**Out of scope:** Response headers and CI checks (03b); an outside penetration test.
