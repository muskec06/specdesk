# faz-47: handoff notes

### 05-release-0-3 — done (1e9e060)
- What exists: `publish` of release.yml (image to GHCR, then the release, then docs.yml for Pages), `scripts/release-notes.mjs`, issue forms, SECURITY.md, the data of 0.3.0 in `RELEASES` (upgrade-data.test.ts).
- For the next step: `behindSpec` (cli/src/acting-user.ts) names the first thing missing.
- Run: `node scripts/release-notes.mjs 0.3.0 https://github.com/muskec06/specdesk`
- Decision: D-407.
- Open: private vulnerability reports are still off on GitHub (only the owner can turn them on; SECURITY.md speaks of them).
