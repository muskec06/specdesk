# Phase 8 / 09a — App languages and translation files

**Goal:** An app declares its languages, the checker finds missing translations, and translators work with CSV.

**Tasks**
- app.yaml `languages: [en, tr]` (first = default); the checker warns on texts missing a declared language (IN001, a warning with file:line; `check` still passes).
- CLI `specdesk i18n export|import <dir> --lang <l>` (CSV of key, source, translation); import writes through patchYaml (line-keeping), checks the result first.

**Done when:** checker and CLI tests green; purchasing has no IN001 warnings; push.

**Out of scope:** UI formats and studio markers (09b), right-to-left layouts, machine translation.
