# Phase 11 / 03b — Rate limits and the integrations screen

**Goal:** Integrations cannot flood the server, and admins see them in the app.

**Tasks**
- Optional rate limit per key (requests per minute), answered with 429 and `retry-after`.
- Admin screen in the UI (admin role): integrations with roles, limits, last use, request count; rotate and revoke; never the secret (shown once after rotate).
- i18n TR + EN; render --text dump.

**Done when:** a key over its limit gets 429; the screen lists and revokes keys in a UI test; push.

**Out of scope:** OAuth client credentials, OIDC (Phase 12).
