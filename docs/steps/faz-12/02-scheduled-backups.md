# Phase 12 / 02 — Scheduled backups

**Goal:** Backups happen without a person running them, and old ones are pruned.

**Tasks**
- `BACKUP_DIR` + `BACKUP_SCHEDULE` (cron, UTC) + `BACKUP_KEEP` (count): the job runner of D-078 writes the `admin backup` file (database + attachments) on schedule; one process runs it (lease).
- Optional S3-compatible target (`BACKUP_S3_URL`, credentials from the environment), only if the user chooses one; otherwise a directory (a mounted volume).
- `specdesk admin backups` lists them; restore stays `admin restore`.
- Tests: schedule fires once across two processes; pruning keeps the newest N; a restore of a scheduled backup matches.

**Done when:** a scheduled backup is written, pruned and restored in a test; deploy docs; push.

**Out of scope:** Point-in-time recovery, WAL shipping (PostgreSQL's own tools).
