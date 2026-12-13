# Phase 8 / 09 — App translations and formats

**Goal:** An app declares its languages, the checker finds missing translations, and values follow the user's locale.

**Tasks**
- app.yaml `languages: [en, tr]` (first = default); the checker warns on labels missing a declared language (new I18 code, a warning, with the file:line).
- CLI `specdesk i18n export|import <dir> --lang <l>` (CSV of key, source, translation) so translators work outside YAML; import writes through patchYaml (line-keeping).
- UI: numbers, money, dates and times formatted with the user's language (Intl), user language saved on the user; render --text uses the same formatter.
- Studio: label inputs edit the current language and show a missing-translation marker.

**Done when:** checker, CLI and UI tests green; purchasing has no I18 warnings; push.

**Out of scope:** Right-to-left layouts, machine translation.
