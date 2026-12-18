# Phase 14 / 05 — Release candidate build

**Goal:** Everything a release needs is built and checked, ready for the user's go.

**Tasks**
- Release workflow that runs only on a `v*` tag: build and test, image with version labels and an SBOM, CLI package tarball, docs site build; a dry-run job on main that does all but publish.
- Clean-machine check: compose quick start from the docs on a fresh container, then upgrade from the 0.1.0 image's database.
- Release checklist in docs (what the user decides: license, registry, docs hosting, tag).

**Done when:** the dry run is green; checklist written; push (no tag, nothing published).

**Out of scope:** Publishing (waits for the user's decisions).
