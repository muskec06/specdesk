# examples/helpdesk — third reference app

Built by a Sonnet subagent in faz-17/02 only through the MCP tools (shell bridge
`packages/evals/dist/agent-cli.js`, brief in `packages/evals/builds/helpdesk.yaml`): customers,
contacts, tickets with a workflow and due times, articles, a board, queues, a calendar,
a monthly report and a dashboard for requesters, agents and leads.

```bash
pnpm specdesk check examples/helpdesk
npx vitest run packages/cli/src/helpdesk.test.ts
```

## Build log

| Measure | Value |
| --- | --- |
| Tool calls | 109 of 120 (42 data, 19 render, 14 spec_patch, 13 spec_write, 10 hook_write, 3 schema, ...) |
| Tool errors | 24 |
| Tokens | 98.9k (context growth 62.7k plus output 36.1k) |
| Wall time | 402 s |
| Acceptance | 10 of 10 checks |

The checks passed, yet reading and running the result by hand showed that three parts did not
work: editing a published article failed, the overdue job read 50 tickets at most and could not
save, and the contact filter did nothing although the agent reported that it works. The next
rerun needs checks for these.

Manual changes after the agent: the hooks got types and error codes; `list` and `update` in
`article.ts` and `_jobs.ts` were corrected (gap 4); `fill_ticket` was listed twice (gap 9); the
filter `customer={customer}` was removed from `ticket.contact` (gap 1).

Since then (faz-17/04a) gaps 1, 2 and 8 are closed in the platform: the contact filter is back and
its hook check gone, "My open tickets" uses `$user`, overdue is the filter `due_at[lt]=$now` instead
of a flag and a job, and a ticket lists the customer's other tickets. Since 04b1 requesters read
published articles by a row rule (`where: status=published`); the copy `published_article` and its
hook are gone. Since 04b2 notes are the field `internal_notes` (`read: [agent, lead]`) instead of
the object `ticket_note`, and only agents and leads set priority, assignee, due time and
resolution (`write`). Since 04c1 the board marks cards by priority and the dashboard is the
start screen (page `home`). Since faz-21/04a somebody without an account can send a ticket
(`forms.contact`); `customer` is optional for those, and the hook files known senders.

## Gaps found, by cost

Requirements that could not be met, or silently wrong:
1. **Done (04a).** A link filter cannot use another field of the record. `customer={customer}` passes `check`,
   then the server skips it, so any contact is accepted. A hook refuses the wrong contact.
2. **Done (04a).** Filters know neither the acting user nor the current time: no "my open tickets", and
   overdue is a stored flag plus a job. `check` accepts `assigned_to=$user` and
   `due_at[lt]=now`; only render and data refuse them (QL004). About 7 calls.
3. **Done (04b1, 04b2).** No permission by row value or by field: published articles are copied into a second object,
   internal notes moved to `ticket_note`, and a requester can change every writable field of
   their own ticket (priority, assignee, due time).
4. **Done (04c1).** Hook code is written blind: the guide does not give the arguments of `ctx.records`, and
   mistakes are not reported. `list(object, {source: id})` ignores the unknown key and returns
   any 50 rows; `update` without a version answers "record not found" (DA003). About 6 calls
   for a probe hook, and two broken hooks in the result.

Smaller:
5. **Done (04c1).** `data` cannot list users, so a link to a user needs an id from nowhere (part of the probe).
6. **Done (04c1).** `render` with sample data crashes with a stack trace on an object with a required readonly
   field (`specdesk render --text examples/helpdesk /ticket/new`).
7. **Done (04c1).** A board has no way to make cards stand out (no `color_by`).
8. **Done (04a).** A record's form cannot list its siblings (other tickets of the same customer).
9. **Done (04c1).** `scaffold hook` on a hook already named in the object writes the name a second time, and it
   then runs twice.
10. **Done (04c1).** A page named `home` is the start screen, but the schema text does not say so.
11. **Done (04c1).** An object outside the menu shows as a loose entry; it cannot be hidden (`ticket_note`, since removed).
12. **Done (04c1).** `data transition` ignores `values`, so a resolve needs an update first.
13. **Done (18/02a).** The sample `note` object still costs two failed checks when `app.yaml` changes
    the roles.
14. **Done (18/01).** A report cannot measure a share (stored as 100 or 0) or the time between two
    fields (`resolve_hours` was set by a hook).

## Rebuild (faz-17/04c2)

A fresh Sonnet subagent built the same brief after the gaps were closed: 59 calls (109 before),
5 tool errors (24), 59.6k tokens (98.9k), all 27 of the now stricter checks (the first build: 21).
This example stays the corrected first build. What the rebuild showed:

- A link to a user took only an id, and an import said that object `user` is not in the spec: an
  email works now.
- Its `after_save` called `ctx.notify` without `await`: such a notification now still belongs to
  the write, and since 18/02a a `ctx.records` call too.
- Gap 13 was smaller, not closed (one failed check instead of two); since 18/02a an unchanged sample
  `note` follows the roles of `app.yaml`.
- Gap 14 was still open: again a hook stored a percentage and the hours. Closed in faz-18/01: the
  report uses `share where in_time=true of resolved_at[null]=false`, and `in_time` and
  `resolve_hours` are computed fields; the hook is gone.
- Smaller, done in 18/02a: DV013 named the contact by id; a requester's form listed transitions of
  other roles as blocked.

Wasted calls of the first build, roughly, from the call log: 7 filter guesses (2), 6 for the user id and the hook
API (4, 5), 5 for the link filter (1), 3 to rescale a stored percentage (14), 8 failed checks
between files that need each other (13 and hooks named before they exist).
