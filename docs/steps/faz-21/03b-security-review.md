# Phase 21 / 03b — Second security review

**Goal:** What was added since the review of Phase 14 is reviewed before the first public form.

**Tasks**

- Review as an attacker: a weak role, a leaked limited or agent key, another tenant's admin, a visitor. Areas: comments, assignments, timeline, live updates, proposals, search, saved filters, field permissions on every read path, people and links, report emails, data kept in the browser.
- A second reviewer who does not know the first one's findings.
- Fix what is found, each with a test that failed before; record the rest with a reason.

**Done when:** `packages/server/src/security.test.ts` holds every attack and passes; push.

**Out of scope:** an outside penetration test; row-level security in PostgreSQL; the load test (04c).
