# Phase 47 / 01b — Side by side

**Goal:** an app that a team wrote by hand and the same on specdesk are held against each other, so that gaps show before people meet them.

The contracts, claims and payments of a contractor are done: 220 lines of spec and no hook gave the same 1740 figures. The app stays out of
this repository.

**Tasks**

- Buying (request, quotes, order, delivery) and the cost of a project against its budget, with invented data and the same comparison of figures.
- The screens: what a person does in each, how many steps it takes, on a phone too.
- A list of what specdesk cannot say: needs a hook, needs a component, not at all.

**Done when:** the list stands here, in general words, and each point is a step, a wish or left for good with a reason.

**Out of scope:** building what is missing.

## What came out

Buying and project cost took 13 more objects, 6 views and one hook (the order of a quote). Of 627 figures 610 were the same; with a second
hook of ten lines 624. The last 3 are one contract billed above its amount on a position that has another: the same way, not tried.

On the screens: reading, approving and comparing quotes (a report with quotes across) take as many steps as by hand, on a phone too. Typing
does not: a request with five lines is one form there and six here, and after each line a way back to the request.

| What it is | Today | Then |
| ---------- | ----- | ---- |
| Lines that are records of their own (something links to them) are typed one page at a time | not at all; `type: table` only while nothing links to a row | step 02b |
| A pick narrowed by a copied field (`filter: "project={project}"` where the project comes from the request) | `SD044`; a `checks` rule refuses the wrong one afterwards | step 02c |
| A record with parts shows none of them until a view says `related` | one line in the view | step 02c: `check` says so |
| A sum of values that rest on sums themselves, with a product, a rounding or a condition | a hook that keeps the value (`SD055` says so since 0.3.1) | stays: rare, and the hook is short |
| Sums up a tree (cost codes of any depth) | a field for each level, or a component | wish |
| Roles of fields by project: who reads amounts in one project only | by role, in every project they can open | wish; first if the pilot has such people |
| The lowest offer marked in each row of a report | read by eye | wish |
| A gantt whose activities follow each other | bars without links | wish |
| A forecast of money from several objects in one line | a block for each object | wish |
| One payment shared over the lines of an order by their weight | a hook | stays: a rule of one trade |
| Steps and limits of an approval set by admins | in the spec, changed in the studio | stays: the spec is the one place |
| Photos taken without a network | kept nowhere | wish; first if the pilot works on sites |
