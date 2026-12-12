# Phase 2 / 01 — Platform tables and users

**Goal:** Tenants, users and memberships the API can authenticate against (D-021, D-029).

**Tasks**
- Schema `sd_core` (created with the migration meta DDL): `tenants`, `users` (email unique, password hash), `memberships` (user × tenant × roles[]), `tokens` (hashed session/API-key tokens, kind, expiry).
- Password hashing with Node `crypto.scrypt` (no new dependency); constant-time compare.
- Core service `createPlatform(db)`: `createTenant`, `createUser`, `addMember`, `verifyPassword`, `issueToken`, `resolveToken`, `revokeToken`.
- Spec: `to: user` links to `sd_core.users` (FK across schemas); validation accepts user ids of the tenant's members.
- `Ctx` gains `roles: string[]` (filled from membership).

**Done when:** Tests on PGlite for users, memberships, tokens (expiry, revoke) and `to: user` links; push.

**Out of scope:** HTTP, permission checks (02), login endpoints (07).
