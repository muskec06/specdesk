# Phase 8 / 09b — Languages in the UI and the studio

**Goal:** People see the app in their language everywhere, and the studio shows missing translations.

**Tasks**
- The language switch offers the app's declared languages; the user's language is saved on the user (server), not only in the browser.
- Numbers, money, dates and times follow the user's language (Intl) on every screen; render --text uses the same formatter (check gaps).
- Studio: label inputs edit the current language and show a missing-translation marker; the check panel lists IN001 warnings.

**Done when:** UI tests green; push.

**Out of scope:** Right-to-left layouts, machine translation.
