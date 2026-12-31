# Phase 39 / 02a — Refused in their language

**Goal:** who reads Turkish is refused in Turkish, by the API too.

**Tasks**

- `ctx.fail` takes a text for each language, as `ctx.notify` does (D-370).
- The language is the choice of the person, else `Accept-Language`, else the first of the app. Every error of the API brings `text`
  beside `message`: words for a person, from the one list `say-error.ts` that the screens use. `code`, `target` and `message` stay.

**Done when:** a test asks every refusal of a two-language app as a Turkish reader and finds no English word.

**Out of scope:** a third language of the screens; names of roles and the command line (02b).
