// SPDX-License-Identifier: AGPL-3.0-or-later
/** The hook contract (D-064): what a hook in hooks/<object>.ts receives. */
import type { FileRef, HookEvent } from '@specdesk/spec';
import type { ListQuery, Scalar } from '../data/query.js';
import type { Ctx, Doc, Input, ListResult } from '../data/records.js';
import type { Db } from '../db/types.js';

export type { FileRef };

declare const steps: unique symbol;

/**
 * What every record has; the interfaces of hooks/_types.d.ts add the fields of the object.
 * `Steps`: the names of its transitions.
 */
export interface HookRecord<Steps extends string = never> {
  /** For the compiler only: no record has it. */
  readonly [steps]?: Steps;
  readonly id: string;
  /** Its number or name. */
  readonly record_name: string;
  readonly version: number;
  readonly created_at: string;
  readonly created_by: string | null;
  readonly updated_at: string;
  readonly updated_by: string | null;
}

/** What every row of a table field has. */
export interface HookRow {
  readonly id: string;
  readonly idx: number;
}

/** Without types: any object, any field. */
export type Untyped = Record<string, Doc>;
type Name<M> = keyof M & string;
/** `A` without types, else `B`. */
type Open<M, A, B> = string extends keyof M ? A : B;
type Draft<T> = {
  [K in keyof T]?: T[K] extends (infer R extends HookRow)[] ? Draft<R>[] : T[K];
};
type Tables<T> = {
  [K in keyof T]-?: T[K] extends HookRow[] ? K : never;
}[keyof T];
type FieldPath<T> = (keyof T & string) | `${Tables<T> & string}[${number}].${string}`;
type StepOf<T> = T extends { readonly [steps]?: infer S } ? Extract<S, string> : never;
type FilterValue<V> = V extends readonly (infer I)[] ? I & Scalar : V extends Scalar ? V : null;

/**
 * What before_save gets: a new record has no id yet and only the fields that were given or have a
 * default, so each may be missing. All other hooks get the record itself, `Objects['loan']`.
 */
export type HookDoc<M = Untyped, O extends Name<M> = Name<M>> = Open<
  M,
  Record<string, unknown>,
  Draft<M[O]>
>;

/** The values of an insert or update. */
export type HookInput<T> = {
  [
    K in Exclude<keyof T, Exclude<keyof HookRecord, 'id'> | (T extends HookRow ? 'idx' : 'id')>
  ]?: T[K] extends (infer R extends HookRow)[] ? HookInput<R>[] : T[K];
};

/** The query of `ctx.records.list`, by the fields of the object. */
export interface HookQuery<T> extends Pick<ListQuery, 'limit' | 'offset'> {
  filter?: { [K in Exclude<keyof T, Tables<T>>]?: FilterValue<T[K]> | null };
  where?: (NonNullable<ListQuery['where']>[number] & { field: keyof T })[];
  sort?: HookSort<T> | HookSort<T>[];
}
export interface HookSort<T> {
  field: keyof T & string;
  dir?: 'asc' | 'desc';
}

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

/** The calendar of hooks and jobs: days are `YYYY-MM-DD`, as date fields have them. */
export interface DayTools {
  /** `addDays('2026-01-31', 1)` is `'2026-02-01'`; the days may be below zero. */
  addDays(day: string, days: number): string;
  /** `addMonths('2026-01-31', 1)` is `'2026-02-28'`: a shorter month ends with its last day. */
  addMonths(day: string, months: number): string;
  /** The days from one to the other, below zero when `to` is earlier. */
  daysBetween(from: string, to: string): number;
}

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

export interface AttachPdfOptions {
  /** Print view name; default: the object's first print view, else the default format. */
  view?: string;
  lang?: string;
  paper?: 'A4' | 'Letter';
  /** File name; default `<record name>.pdf`. */
  name?: string;
}

/**
 * Renders a record as PDF with a print format (D-113, D-114); undefined when a record is not
 * there for `ctx`. Injected by the host (`specdesk serve`), so core and server need no UI code.
 */
export type PdfRenderer = (
  db: Db,
  ctx: Ctx,
  object: string,
  /** Several: one document, labels side by side on a sheet (D-319). */
  id: string | readonly string[],
  /**
   * `origin`: the address the app was asked at, for the code of a record (D-312). `first`: the
   * first free place of a sheet of labels, from 1.
   */
  opts: {
    view?: string;
    lang: string;
    paper: 'A4' | 'Letter';
    origin?: string;
    first?: number;
    /** For a label printer of so many dots an inch, instead of a PDF (D-341); needs `paper`. */
    zpl?: 203 | 300;
  },
) => Promise<Uint8Array | undefined>;

/**
 * A hook. before_save gets the whole record about to be written (it may change fields)
 * and, on update, the stored record as `prev`; the hook of a transition the same, with the new
 * state, before it is written (D-073); after_save the saved record and `prev`;
 * before_delete/after_delete/after_restore the record.
 */
export type HookFn = (ctx: HookContext, doc: HookDoc, prev?: HookDoc) => void | Promise<void>;

/** Resolved hooks: object → event → functions in spec order. */
export type Hooks = Map<
  string,
  Partial<Record<HookEvent, { name: string; fn: HookFn }[]>> & {
    /** Transition name → its hook (D-073). */
    transitions?: Record<string, { name: string; fn: HookFn }>;
  }
>;

/** Thrown by `ctx.fail`: a 422 at a field with the hook's own code. */
export class HookFailure extends Error {
  constructor(
    readonly target: string,
    readonly code: string,
    readonly detail: string,
  ) {
    super(`${target} ${code} ${detail}`);
    this.name = 'HookFailure';
  }
}

/** Any other error a hook throws: the write is rolled back and the hook named. */
export class HookError extends Error {
  constructor(
    readonly hook: string,
    readonly object: string,
    readonly event: HookEvent | 'transition',
    cause: unknown,
  ) {
    const first = (cause instanceof Error ? cause.message : String(cause)).split('\n')[0];
    super(`hook ${hook} (${object} ${event}) failed: ${first}`, { cause });
    this.name = 'HookError';
  }
}

/** For whoever sent the values: what the hook itself says can name tables, paths or addresses. */
export const hookFailed = (e: HookError): string =>
  `hook ${e.hook} (${e.object} ${e.event}) failed; the server log says why`;
