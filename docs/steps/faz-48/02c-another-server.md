# Phase 48 / 02c — A route asks another server

**Goal:** a route may ask another server without holding the database.

**Tasks**

- A call to another server belongs outside the transaction and has a time limit: where in the function it stands, what happens when it fails or is late, and to which hosts it may go. Its key comes from the environment of the server, named in app.yaml, and never stands in the repository, in an answer or in a log.
- A route has a time limit as a whole: a function that never ends holds its transaction today, only each statement is limited.
- A test and `specdesk route` answer for the other server without a network.

**Done when:** a route asks a server of the test that is slow, wrong or gone without holding the database, and the caller reads what happened.

**Out of scope:** reading devices on a schedule (03a).
