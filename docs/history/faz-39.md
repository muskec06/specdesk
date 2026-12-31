# Phase 39 — Told in time (done)

| Step | Status | Commit |
| --- | --- | --- |
| [01-a-hook-is-checked-where-it-is-written](../steps/faz-39/01-a-hook-is-checked-where-it-is-written.md) | done | 5642fc2 |
| [02a-refused-in-their-language](../steps/faz-39/02a-refused-in-their-language.md) | done | a4199ef |
| [02b-roles-and-commands-in-their-language](../steps/faz-39/02b-roles-and-commands-in-their-language.md) | done | a0ca818 |
| [03-a-change-in-one-go](../steps/faz-39/03-a-change-in-one-go.md) | done | 5480b35 |
| [04-seen-before-it-is-sent](../steps/faz-39/04-seen-before-it-is-sent.md) | done | b574a4d |
| [05-days-that-count](../steps/faz-39/05-days-that-count.md) | done | e41975b |
| [06-phase-39-close](../steps/faz-39/06-phase-39-close.md) | done | 862f257 |

## Handoff notes

### faz-39/01 — done (5642fc2)

- What there is: `checkHookNames` (cli/src/hook-names.ts) compiles `hooks/*.ts` in memory against the types of the spec; `check` and `hook_write` tell HK005 with the nearest name; `scaffold hook` writes `_types.d.ts` with the first hook.
- For the next step: `checkHookNames(dir, model, overrides)` takes texts that are not on disk yet.
- Run: `npx vitest run packages/cli/src/hook-names.test.ts`
- Decision: D-374.
- Open: the start of the server does not check; a `check` with hooks takes about a second longer.

### faz-39/02a — done (a4199ef)

- What there is: `ctx.fail` takes `{ en, tr }`; `Ctx.lang` (users.lang, else `acceptedLang` in server/src/accept-language.ts, else the first language of the app); every error of the API has `text` from `issueWords` (cli/src/notice-words.ts over say-error.ts).
- For the next step: `sayIssue` and its relatives take the objects of a model; names of roles need the app too.
- Run: `npx vitest run packages/cli/src/issue-words.test.ts packages/ui/src/node/plain-words.test.ts`
- Decision: D-375.
- Open: lines of an import and of a bulk action carry no `text` (the screens word them); step 02 was split, 02b has roles and the command line.

### faz-39/02b — done (a0ca818)

- What there is: `role_labels` in app.yaml (spec/src/schema.ts, `checkRoleLabels` SD036, i18n, studio); `roleLabel(role, app, lang)` in ui/src/model/role-label.ts; `data` commands add the words of a refusal in the language of `--user`; `check` tells a one-language text of `ctx.fail`/`ctx.notify` (IN001, `oneLanguage` in cli/src/hook-names.ts).
- For the next step: say-error.ts takes `{ objects, app? }`.
- Run: `npx vitest run packages/spec/src/role-labels.test.ts packages/cli/src/hook-names.test.ts`
- Decision: D-376.
- Open: the pages of integrations, watches and the demo sign-in still show the names of roles.

### faz-39/03 — done (5480b35)

- What there is: `applyChange` (core/src/migrate/change.ts): the roomy schema, moves and fills, the real schema, in one transaction; `db plan|apply --move <object>.<field>:<old>=<new> --fill <object>.<field>=<value>`; MG016 (required field without a value) in `db plan`.
- For the next step: the dry run of `db plan` runs the change and rolls it back.
- Run: `npx vitest run packages/cli/src/db-change.test.ts`
- Decision: D-377.
- Open: options of a multiselect are not moved.

### faz-39/04 — done (b574a4d)

- What there is: `trial(db, model, dir, work)` (cli/src/trial.ts): work in a transaction that is taken back, told as changes, notices and emails; `jobs run reminders|watches|<job> --at`, `data insert|update|transition --dry-run --at`; `clock` of `createRecordService`; `SMTP_URL=file:<folder>` (cli/src/mail.ts); `admin outbox --show`, `admin invite`.
- For the next step: `parseAt(text, zone)` reads a time on the clock of the app.
- Run: `npx vitest run packages/cli/src/trial.test.ts`
- Decision: D-378.
- Open: a trial keeps the locks of what it touches until it is taken back; a watch with `for:` tells nothing at a first look.

### faz-39/05 — done (e41975b)

- What there is: days in expressions (`checkDays`, `dayMath` in spec/src/expr.ts); `{customer.city}` in titles (`namedField` in spec/src/named-field.ts, `ruleTitle` and `readableWords` in core/src/data/notices.ts); options by label in `--values` (cli/src/option-labels.ts).
- For the next step: the replay of `tool-loans` has no arithmetic in hooks any more.
- Run: `npx vitest run packages/spec/src/expr.test.ts packages/cli/src/notice-far.test.ts`
- Decision: D-379.
- Open: no months in expressions; a title reads over one link.

### faz-39/06 — done (862f257)

- What there is: `tool-loans` with less code and the evals of `packages/evals/results` (2026-12-31), an acceptance run with a music school, a review of the phase (two high, two medium, four low, all mended), the plan of phase 40.
- Mended: SD048 looks at `{link.field}`; `checkExpr` looks at each side once; a dotted title goes by the view of the reader (`records.ts`, `readableWords`); `trial` tries again and gives way (`lock_timeout`); `writeDueEmails({ after })`; `platformFits` before a trial.
- For the next step: 40/01 adds functions in spec/src/expr.ts (`FUNCTIONS`, `checkCall`) and needs them in the browser too; the start package has 1.4 KB left.
- Run: `npx vitest run packages/cli/src/notice-far.test.ts packages/cli/src/trial.test.ts packages/spec/src/expr.test.ts`
- Open: weekday and `$today` in counts need a hook; emails are turned on from a screen only; phase 40 has both.

### faz-39/06 — done (862f257)

- What there is: `tool-loans` with less code and the evals of `packages/evals/results` (2026-12-31), an acceptance run with a music school, a review of the phase (two high, two medium, four low, all mended), the plan of phase 40.
- Mended: SD048 looks at `{link.field}`; `checkExpr` looks at each side once; a dotted title goes by the view of the reader (`records.ts`, `readableWords`); `trial` tries again and gives way (`lock_timeout`); `writeDueEmails({ after })`; `platformFits` before a trial.
- For the next step: 40/01 adds functions in spec/src/expr.ts (`FUNCTIONS`, `checkCall`) and needs them in the browser too; the start package has 1.4 KB left.
- Run: `npx vitest run packages/cli/src/notice-far.test.ts packages/cli/src/trial.test.ts packages/spec/src/expr.test.ts`
- Open: weekday and `$today` in counts need a hook; emails are turned on from a screen only; phase 40 has both.
