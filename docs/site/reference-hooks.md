# Reference: hook context

<!-- Generated from packages/core/src/hooks/types.ts and packages/core/src/jobs/runner.ts by packages/cli/src/reference.ts; do not edit. -->

A hook is a function exported by `hooks/<object>.ts` and named in the spec (`hooks: { before_save: check_dates }` or a workflow transition `hook:`). Jobs are exported by `hooks/_jobs.ts` and scheduled in `app.yaml`. Time and records come from `ctx`, never from the machine (HK003). Import the types with `import type { HookContext, HookDoc } from '@specdesk/core'`.

## HookFn

```ts
/**
 * A hook. before_save gets the whole record about to be written (it may change fields)
 * and, on update, the stored record as `prev`; after_save the saved record and `prev`;
 * before_delete/after_delete/after_restore the record.
 */
export type HookFn = (ctx: HookContext, doc: HookDoc, prev?: HookDoc) => void | Promise<void>;
```

## HookContext

```ts
export interface HookContext {
  tenantId: string;
  userId?: string;
  roles?: string[];
  now: Date;
  /** The date at `now` in the app's time zone (YYYY-MM-DD). */
  today: string;
  object: string;
  /** 'transition' for a workflow transition hook (then `transition` names it). */
  event: HookEvent | 'transition';
  transition?: string;
  records: HookRecords;
  /** Stops the write with a field error: 422 `<object>.<field> <code> <message>`. */
  fail(field: string, code: string, message: string): never;
  /** Notifies a user or every member with a role about this record (D-076); never the actor. */
  notify(to: { user: string } | { role: string }, title: string): Promise<void>;
  /**
   * Renders this record with a print format and stores the PDF in an attachment field
   * (D-114); returns the saved record. For after_save and transition hooks; the file write
   * runs no hooks. Present when the server has a PDF renderer and a file store.
   */
  attachPdf?(field: string, opts?: AttachPdfOptions): Promise<Doc>;
}
```

## HookRecords

```ts
/** Record access inside a hook: same transaction and tenant, full access, platform writes. */
export interface HookRecords {
  get(object: string, id: string): Promise<Doc | undefined>;
  /**
   * `{ rows, total }`; query: `{ filter: { status: 'open' }, where: [{ field, op, value }],
   * sort: { field, dir }, limit, offset }` (limit 50 unless given, at most 500).
   */
  list(object: string, query?: ListQuery): Promise<ListResult>;
  insert(object: string, input: Input): Promise<Doc>;
  /**
   * `{ status: 'done' }` writes over the latest state, also when others save the record at the
   * same time. With the version read, `{ version: rec.version, stock: rec.stock - 1 }`, the save
   * fails when the record changed since: for a value worked out from what was read.
   */
  update(object: string, id: string, patch: Input & { version?: number }): Promise<Doc>;
  remove(object: string, id: string, version?: number): Promise<void>;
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
export interface JobContext {
  tenantId: string;
  /** When this run started. */
  now: Date;
  /** The date then in the app's time zone (YYYY-MM-DD). */
  today: string;
  job: string;
  /** Full access, in the run's transaction. */
  records: HookRecords;
  /** Notifies a user or every member with a role (D-076). */
  notify(
    to: { user: string } | { role: string },
    title: string,
    record?: { object: string; id: string },
  ): Promise<void>;
}
```
