# Phase 39 / 02 — Refused in their language

**Goal:** who reads Turkish is refused in Turkish, by the API too.

**Tasks**

- `ctx.fail` takes a text for each language, as `ctx.notify` does (D-370); `i18n` names the places it cannot translate.
- The API words `message` of a `checks` rule and of a hook in the language of the person (their choice, else `Accept-Language`, else the
  first of the app); errors of the platform have a Turkish text too, from the one list `say-error.ts` uses today. `code` and `target` stay.
- Names of roles take a label by language (`roles: [front, { name: owner, label: {...} }]`), shown on the People screen and in the studio.
- `data ...` and `db ...` say a refusal in the language of `--user`; the first column of an export too.

**Done when:** a test asks every refusal of a two-language app as a Turkish reader and finds no English word.

**Out of scope:** a third language of the screens.
