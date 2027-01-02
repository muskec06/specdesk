# Phase 48 / 02b — A route in use

**Goal:** a route of the app is called from a page and from the command line, and may ask another server.

**Tasks**

- Views call a route with a hook beside those of 01a: what it takes and gives is typed, a refusal stands where the others stand, records it wrote are read again. The component names the route it calls, and `check` knows it. Drawn views get answers in a test; the text form shows them too.
- The command line calls one in a test or at a server with a key: `specdesk route <dir> <name> ...`, with the roles of a user, and taken back unless told otherwise (D-378).
- A call to another server belongs outside the transaction and has a time limit: where in the function it stands, what happens when it fails or is late, and to which hosts it may go. Its key comes from the environment of the server, named in app.yaml, and never stands in the repository, in an answer or in a log.

**Done when:** a page of `examples/workshop` calls both routes, and a route asks a server of the test that is slow, wrong or gone without holding the database.

**Out of scope:** reading devices on a schedule (03a).
