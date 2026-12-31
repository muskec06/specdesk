# Phase 39 / 02b — Roles and commands in their language

**Goal:** a role has a name people read, and the command line speaks the language of `--user`.

**Tasks**

- Names of roles take a label by language (`roles: [front, { name: owner, label: {...} }]`), shown on the People screen, in refusals and
  in the studio.
- `data ...` and `db ...` say a refusal in the language of `--user`; the first column of an export too.
- `i18n` names the texts of `ctx.fail` and `ctx.notify` that are written in one language only.

**Done when:** a Turkish reader finds no role in English on the People screen, and `data insert --user` refuses in Turkish.

**Out of scope:** a third language of the screens.
