// SPDX-License-Identifier: AGPL-3.0-or-later
/** The hook contract (D-064): what a hook in hooks/<object>.ts receives. */
import type { HookEvent } from '@specdesk/spec';
import type { ListQuery } from '../data/query.js';
import type { Ctx, Doc, Input, ListResult } from '../data/records.js';
import type { Db } from '../db/types.js';

export type HookDoc = Record<string, unknown>;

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
 * and, on update, the stored record as `prev`; after_save the saved record and `prev`;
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
