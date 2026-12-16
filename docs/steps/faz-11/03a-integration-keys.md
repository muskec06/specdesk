# Phase 11 / 03a — API keys per integration

**Goal:** Each outside system gets its own key with its own roles and object limits, so its
access can be limited, seen and revoked.

**Tasks**
- Integration users: `specdesk admin integration add <tenant> <name> --roles ... [--read objs] [--write objs] [--days n]` issues a key bound to a named integration (not a person); `list`, `rotate`, `revoke`.
- Last used time and request count per key; history entries name the integration.
- Object limits per key (read/write) narrower than its roles, checked in the record service (PE002).

**Done when:** an integration key reads orders but is refused elsewhere; a revoked key fails at once; push.

**Out of scope:** rate limits and the admin screen (03b); OAuth client credentials, OIDC (Phase 12).
