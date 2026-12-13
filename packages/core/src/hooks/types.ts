// SPDX-License-Identifier: AGPL-3.0-or-later
/** The hook contract (D-064): what a hook in hooks/<object>.ts receives. */
import type { HookEvent } from '@specdesk/spec';
import type { ListQuery } from '../data/query.js';
import type { Doc, Input, ListResult } from '../data/records.js';

export type HookDoc = Record<string, unknown>;

/** Record access inside a hook: same transaction and tenant, full access, platform writes. */
export interface HookRecords {
  get(object: string, id: string): Promise<Doc | undefined>;
  list(object: string, query?: ListQuery): Promise<ListResult>;
  insert(object: string, input: Input): Promise<Doc>;
  update(object: string, id: string, patch: Input & { version: number }): Promise<Doc>;
  remove(object: string, id: string, version?: number): Promise<void>;
}

export interface HookContext {
  tenantId: string;
  userId?: string;
  roles?: string[];
  now: Date;
  object: string;
  /** 'transition' for a workflow transition hook (then `transition` names it). */
  event: HookEvent | 'transition';
  transition?: string;
  records: HookRecords;
  /** Stops the write with a field error: 422 `<object>.<field> <code> <message>`. */
  fail(field: string, code: string, message: string): never;
  /** Notifies a user or every member with a role about this record (D-076); never the actor. */
  notify(to: { user: string } | { role: string }, title: string): Promise<void>;
}

/**
 * A hook. before_save gets the whole record about to be written (it may change fields)
 * and, on update, the stored record as `prev`; after_save the saved record and `prev`;
 * before_delete/after_delete the record.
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
