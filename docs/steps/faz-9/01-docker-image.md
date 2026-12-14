# Phase 9 / 01 — Docker image

**Goal:** One container image runs any specdesk app against PostgreSQL.

**Tasks**
- Multi-stage `Dockerfile` (Node 22 slim, pnpm deploy of the CLI and the built UI, non-root user); the app directory is mounted or copied to `/app`.
- `docker-compose.yml` for the example: postgres + specdesk (`serve /app --migrate`, files volume, port 8080).
- `.dockerignore`; image size noted in the handoff (target < 250 MB).
- CI job builds the image and runs a container check: `/api/v1/_health` answers, a login works (no push to a registry).

**Done when:** CI builds and checks the image; push.

**Out of scope:** Publishing the image (09 asks the user), Kubernetes.
