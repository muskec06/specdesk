# Phase 48 / 02 — A route of its own

**Goal:** what the routes of the objects cannot say, an app adds as a route, and it is as safe as the others.

**Tasks**

- Declared in `app.yaml`, written in `hooks/_routes.ts` like a job: name, method, who may call it (`roles`), what it takes and gives as fields of the spec. Under a prefix of its own, so that it never covers a route of the platform.
- The platform does the rest: sign-in and keys, tenant, limits, size, checking what comes, one transaction, errors in the one form, the OpenAPI document, `specdesk types`. A parameter it did not declare is refused (D-415).
- `ctx.records` has the rights of the caller. Full access, as hooks have, is another name and is seen in the code.
- A call to another server belongs outside the transaction and has a time limit; where its key comes from without standing in the repository.
- `check` names a route without a function and a function without a route; views call it with the hooks of 01a; the command line can call it in a test.
- The tests that go through every route (rights, strangers, parameters) take these in by themselves.

**Done when:** an example has one that reads and one that writes, and the security tests cover both without a word about them.

**Out of scope:** calls without an account (a webhook that comes in, with a signature): planned when somebody needs it.
