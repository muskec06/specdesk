# Phase 5 / 08 — Scheduled jobs

**Goal:** Hooks that run on a schedule, once per tenant, safely with several server processes.

**Tasks**
- `_app.yaml` `jobs: { <name>: { cron, hook, tenant: each } }`; check codes JB001… (cron syntax, missing hook).
- Runner in `specdesk serve`: next-run table `sd_core.jobs` with a lease row so only one process runs a job; runs logged (status, duration, error line); UTC.
- CLI `specdesk jobs list|run <name>` for manual and test runs.
- examples/purchasing: daily job flags orders past their delivery date (notification to the buyer).

**Done when:** Tests with a fake clock: schedule, lease, failure logging, manual run; push.

**Out of scope:** Distributed queues, retries with backoff beyond one retry.
