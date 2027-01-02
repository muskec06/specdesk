# Reference: hook context

<!-- Generated from packages/core/src/hooks/types.ts, packages/core/src/jobs/runner.ts and packages/core/src/routes/run.ts by packages/cli/src/reference.ts; do not edit. -->

A hook is a function exported by `hooks/<object>.ts` and named in the spec (`hooks: { before_save: check_dates }` or a workflow transition `hook:`). Jobs are exported by `hooks/_jobs.ts` and scheduled in `app.yaml`. Time and records come from `ctx`, never from the machine (HK003).

`specdesk types <dir>` writes `hooks/_types.d.ts` with the fields of each object. A hook that uses it does not compile with a field, object or option the spec does not have:

```ts
import type { HookContext, HookDoc } from '@specdesk/core';
import type { Objects } from './_types.d.ts';

export function check_due(ctx: HookContext<Objects, 'loan'>, doc: HookDoc<Objects, 'loan'>): void {
  if (doc.due && doc.due < ctx.today) ctx.fail('due', 'XX001', 'the due date is in the past');
}
```

`before_save` gets a `HookDoc`: a new record has no id yet, and what was not given is missing. The other hooks and `prev` get the record, `Objects['loan']`. `before_save` and the hook of a transition run before the record is written: they change the fields of `doc`; `after_save` runs after it and writes the record with `ctx.records.update`; `ctx.records.transition` runs a step of a workflow. Decimals and money are strings, so `Number()` comes before a sum. A job takes `JobContext<Objects>`. Without the file, or in a hook for several apps, `HookContext` and `HookDoc` alone take any name.

## HookFn

```ts
/**
 * A hook. before_save gets the whole record about to be written (it may change fields)
 * and, on update, the stored record as `prev`; the hook of a transition the same, with the new
 * state, before it is written (D-073); after_save the saved record and `prev`;
 * before_delete/after_delete/after_restore the record.
 */
export type HookFn = (ctx: HookContext, doc: HookDoc, prev?: HookDoc) => void | Promise<void>;
```

## HookContext

```ts
/**
 * `HookContext<Objects, 'loan'>` with the `Objects` that `specdesk types` writes to hooks/_types.d.ts:
 * a wrong object, field or option does not compile. `HookContext` alone takes any name.
 */
export interface HookContext<M = Untyped, O extends Name<M> = Name<M>> extends DayTools {
  tenantId: string;
  userId?: string;
  roles?: string[];
  now: Date;
  /** The date at `now` in the app's time zone (YYYY-MM-DD). */
  today: string;
  object: O;
  /** 'transition' for a workflow transition hook (then `transition` names it). */
  event: HookEvent | 'transition';
  transition?: string;
  records: HookRecords<M>;
  /**
   * Stops the write with a field error: 422 `<object>.<field> <code> <message>`.
   * `message`: a text, or one for each language (`{ en, tr }`): the person reads theirs.
   */
  fail(field: FieldPath<M[O]>, code: string, message: string | Record<string, string>): never;
  /**
   * Notifies a user or every member with a role about this record (D-076); never the actor.
   * `title`: a text, or one for each language (`{ en, tr }`): everybody reads theirs.
   */
  notify(
    to: { user: string } | { role: string },
    title: string | Record<string, string>,
  ): Promise<void>;
  /**
   * Renders this record with a print format and stores the PDF in an attachment field
   * (D-114); returns the saved record. For after_save hooks; the file write
   * runs no hooks. Present when the server has a PDF renderer and a file store.
   */
  attachPdf?(field: keyof M[O] & string, opts?: AttachPdfOptions): Promise<M[O]>;
}
```

```ts
/** The calendar of hooks and jobs: days are `YYYY-MM-DD`, as date fields have them. */
export interface DayTools {
  /** `addDays('2026-01-31', 1)` is `'2026-02-01'`; the days may be below zero. */
  addDays(day: string, days: number): string;
  /** `addMonths('2026-01-31', 1)` is `'2026-02-28'`: a shorter month ends with its last day. */
  addMonths(day: string, months: number): string;
  /** The days from one to the other, below zero when `to` is earlier. */
  daysBetween(from: string, to: string): number;
}
```

## HookDoc

```ts
/**
 * What before_save gets: a new record has no id yet and only the fields that were given or have a
 * default, so each may be missing. All other hooks get the record itself, `Objects['loan']`.
 */
export type HookDoc<M = Untyped, O extends Name<M> = Name<M>> = Open<
  M,
  Record<string, unknown>,
  Draft<M[O]>
>;
```

## HookRecords

```ts
/** Record access inside a hook: same transaction and tenant, full access, platform writes. */
export interface HookRecords<M = Untyped> {
  get<O extends Name<M>>(object: O, id: string): Promise<M[O] | undefined>;
  /**
   * `{ rows, total }`; query: `{ filter: { status: 'open' }, where: [{ field, op, value }],
   * sort: { field, dir }, limit, offset }` (limit 50 unless given, at most 500).
   */
  list<O extends Name<M>>(
    object: O,
    query?: Open<M, ListQuery, HookQuery<M[O]>>,
  ): Promise<Open<M, ListResult, { rows: Omit<M[O], Tables<M[O]>>[]; total: number }>>;
  insert<O extends Name<M>>(object: O, input: Open<M, Input, HookInput<M[O]>>): Promise<M[O]>;
  /**
   * `{ status: 'done' }` writes over the latest state, also when others save the record at the
   * same time. With the version read, `{ version: rec.version, stock: rec.stock - 1 }`, the save
   * fails when the record changed since: for a value worked out from what was read.
   */
  update<O extends Name<M>>(
    object: O,
    id: string,
    patch: Open<M, Input, HookInput<M[O]>> & { version?: number },
  ): Promise<M[O]>;
  remove(object: Name<M>, id: string, version?: number): Promise<void>;
  /**
   * `transition('lease', id, 'start')` runs a step of the workflow as its button does: from the
   * same states, with its `if`, `require`, `set`, hook, notices and emails. Roles, approvals and
   * `not_by` are for people and not asked. `values` are saved with it, as those it requires.
   */
  transition<O extends Name<M>>(
    object: O,
    id: string,
    name: Open<M, string, StepOf<M[O]>>,
    values?: Open<M, Input, HookInput<M[O]>>,
  ): Promise<M[O]>;
}
```

## AttachPdfOptions

```ts
export interface AttachPdfOptions {
  /** Print view name; default: the object's first print view, else the default format. */
  view?: string;
  lang?: string;
  paper?: 'A4' | 'Letter';
  /** File name; default `<record name>.pdf`. */
  name?: string;
}
```

## JobContext

```ts
/** `JobContext<Objects>` knows the fields, as `HookContext` does. */
export interface JobContext<M = Untyped> extends DayTools {
  tenantId: string;
  /** When this run started. */
  now: Date;
  /** The date then in the app's time zone (YYYY-MM-DD). */
  today: string;
  job: string;
  /** Full access, in the run's transaction. */
  records: HookRecords<M>;
  /** Notifies a user or every member with a role (D-076). */
  notify(
    to: { user: string } | { role: string },
    title: string | Record<string, string>,
    record?: { object: keyof M & string; id: string },
  ): Promise<void>;
}
```

## RouteContext

For the functions of [routes of your own](routes.md), in `hooks/_routes.ts`.

```ts
/** What the function of a route gets; `RouteContext<Objects>` knows the fields, as `HookContext` does. */
export interface RouteContext<M = Untyped> extends RouteBase<M> {
  /** Notifies a user or every member with a role; never who asks. Not in a `get`. */
  notify(
    to: { user: string } | { role: string },
    title: string | Record<string, string>,
    record?: { object: keyof M & string; id: string },
  ): Promise<void>;
}
```

```ts
export interface RouteBase<M = Untyped> extends DayTools {
  tenantId: string;
  userId?: string;
  roles: string[];
  now: Date;
  /** The date at `now` in the app's time zone (YYYY-MM-DD). */
  today: string;
  route: string;
  /**
   * In the transaction of the route, with the rights of who asks: what they may not see is not
   * there, what they may not write is refused. Fields, states and locks are kept as in a form.
   */
  records: HookRecords<M>;
  /** The same with full access, as hooks have: what comes of it is for the function to answer for. */
  fullAccess: HookRecords<M>;
  /**
   * Stops the route and takes back what it wrote: 422 `<route>.<field> <code> <message>`.
   * `field`: one it takes, or null. `message`: a text, or one for each language (`{ en, tr }`).
   */
  fail(field: string | null, code: string, message: string | Record<string, string>): never;
}
```

For the `ask` of a route, which [asks another server](routes.md#asking-another-server):

```ts
/** What the `ask` of a route gets (D-422): no transaction is open, and its records only read. */
export interface AskContext<M = Untyped> extends RouteBase<M> {
  /**
   * Asks a server of app.yaml `servers:` and gives the JSON of its answer (else the text). Anything but
   * a 2xx in time throws an AskFault: who calls the route reads 502 `AP502`, unless the function catches it.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ask<T = any>(server: string, request?: AskRequest): Promise<T>;
}
```
