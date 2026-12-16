# Phase 11 / 03 — API keys per integration

**Goal:** Each outside system gets its own API key with its own roles, so access can be limited, seen and revoked.

**Tasks**
- Integration users: `specdesk admin integration add <name> --roles ...` issues a key bound to a named integration (not a person); list, rotate, revoke.
- Last used time and request count per key; audit entries name the integration.
- Optional limits per key: allowed objects (read/write) narrower than its roles, rate limit.
- Admin screen in the UI (admin role) listing keys without showing secrets.

**Done when:** an integration key reads orders but is refused elsewhere; a revoked key fails at once; push.

**Out of scope:** OAuth client credentials, OIDC (Phase 12).
