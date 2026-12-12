# Phase 2 / 07 — Login, sessions and API keys

**Goal:** People and agents can get credentials.

**Tasks**
- `POST /api/v1/_auth/login` (email, password, tenant) → session cookie (HttpOnly, SameSite=Lax) + token; `POST /_auth/logout`; `GET /_auth/me`.
- API keys: `POST /_auth/keys` (name, roles subset, expiry) returns the key once; `DELETE /_auth/keys/:id`.
- Rate limit login attempts per email+IP (in memory, simple).
- CLI: `specdesk admin create-tenant`, `create-user`, `add-member`, `create-key` (for local setup and agents).

**Done when:** Tests for login, wrong password, expired/revoked tokens, key scopes; push.

**Out of scope:** OAuth/OIDC, password reset e-mails (Phase 9).
