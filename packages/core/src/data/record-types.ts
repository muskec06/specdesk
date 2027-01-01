// SPDX-License-Identifier: AGPL-3.0-or-later
/** Who acts, what a record is, and what the record service does. */
import type { SpecModel } from '@specdesk/spec';
import type { Db, Row } from '../db/types.js';
import type { FileStore } from '../files/store.js';
import type { Hooks, PdfRenderer } from '../hooks/types.js';
import type { Notifier } from '../notify/notify.js';
import type { AggregateQuery, AggregateRow } from './aggregate.js';
import type { ApprovalState } from './approvals.js';
import type { AuditEntry } from './audit.js';
import type { ListQuery } from './query.js';
import type { Named } from './stand-ins.js';
import type { WriteOptions } from './validate.js';

/** Who is acting. Every query is limited to `tenantId` (D-020). */
export interface Ctx {
  tenantId: string;
  userId?: string;
  /**
   * Roles of the user in the tenant (from the membership / token). Undefined means
   * trusted code with full access (D-034); the API always sets it.
   */
  roles?: string[];
  /** The language of the person: a hook refuses in it (faz-39/02a). */
  lang?: string;
  /** Objects an integration key may read/write (faz-11/03a); undefined = no limit. */
  limits?: { read?: string[]; write?: string[] };
  /** An agent key (faz-15/05a): reads, and its writes become proposals (D-176). */
  agent?: boolean;
  /** Who the user stands in for while they run a transition (faz-24/03c); `roles` are theirs. */
  behalf?: string;
  /** Set while a proposal is applied: the audit entry names it (faz-15/05a). */
  proposal?: string;
  /** Set while an import writes or is taken back (faz-25/02b). */
  import?: string;
}

/** A record as returned: columns plus one array per table field (child rows by idx). */
export type Doc = Row & { id: string; record_name: string; version: number };

export type Input = Record<string, unknown>;

export interface ListResult {
  rows: Doc[];
  total: number;
  /** Of a level of a tree: how many of the records stand under each row that has some. */
  children?: Record<string, number>;
  /** Of the top of a tree: the rows that stand under themselves (data from before the tree). */
  loops?: string[];
  /** The groups the rows stand in, in order (`_group`). */
  groups?: ListGroup[];
  /** What the fields of `totals` add up to over all records, amounts in the app's currency. */
  totals?: Totals;
  /** Why there are none, e.g. a missing rate; the rows are there all the same. */
  totals_problem?: { target: string; code: string; message: string; hint: string };
}

/** Sums as decimal text by field; null: no record has a value. */
export type Totals = Record<string, string | null>;

export interface ListGroup {
  /** Its value: an id for a link, the first day of a period; null: without one. */
  key: string | null;
  /** All its records, also those on other pages. */
  count: number;
  /** Which of them the first one here is, from 1. */
  at: number;
  /** How many stand here. */
  rows: number;
  /** Over all its records, also those on other pages. */
  totals?: Totals;
}

/** The record others belong to and go along with (D-403). */
export interface Whole {
  object: string;
  id: string;
}

export interface RecordService {
  /** Validates (DVxxx, all issues at once), applies defaults, then writes. */
  insert(
    ctx: Ctx,
    object: string,
    input: Input,
    /** `key` becomes the id: the same one again gives the record it made (D-256). */
    opts?: WriteOptions & { key?: string },
  ): Promise<Doc>;
  get(ctx: Ctx, object: string, id: string): Promise<Doc | undefined>;
  /** `patch.version` must equal the stored version (optimistic locking). */
  update(
    ctx: Ctx,
    object: string,
    id: string,
    patch: Input & { version: number },
    opts?: WriteOptions,
  ): Promise<Doc>;
  /**
   * Deletes a record; it stays in the database with its files and can be restored. With
   * `version`, fails when the record changed meanwhile.
   */
  /**
   * `unlock`: also in a locked state, to take back what made it. `alone`: refused when records
   * belong to it, which go along otherwise. `within`: it goes along with this record, which asked
   * for everything already.
   */
  remove(
    ctx: Ctx,
    object: string,
    id: string,
    version?: number,
    opts?: { unlock?: boolean; alone?: boolean; within?: Whole },
  ): Promise<void>;
  /**
   * Brings a deleted record back as it was (D-227), for who may delete and read it. Every
   * clash is named at once: a unique value or name taken meanwhile (DV023), a linked record
   * deleted after this one (DV024).
   */
  restore(ctx: Ctx, object: string, id: string, opts?: { within?: Whole }): Promise<Doc>;
  /** Parent rows only (no child tables), newest first unless sorted. */
  list(ctx: Ctx, object: string, query?: ListQuery): Promise<ListResult>;
  /** Of these ids, those of records the caller may read. */
  readable(ctx: Ctx, object: string, ids: readonly string[]): Promise<Set<string>>;
  /** The rows of one table field of these records, by record and in their order; as `list` reads. */
  lines(
    ctx: Ctx,
    object: string,
    field: string,
    ids: readonly string[],
  ): Promise<Map<string, Row[]>>;
  /** One number field of these records, for the server itself: no rights are asked. */
  numbers(
    tenantId: string,
    object: string,
    field: string,
    ids: readonly string[],
  ): Promise<Map<string, number>>;
  /** Refuses who may not change this field of the record now, as an update of it would. */
  changeable(ctx: Ctx, object: string, id: string, field: string): Promise<void>;
  /** Counts and sums over the rows the caller may read (D-059). */
  aggregate(ctx: Ctx, object: string, query: AggregateQuery): Promise<AggregateRow[]>;
  /**
   * Runs a workflow transition (D-073): state, role, `if` and `require` are checked, `set`
   * and the hook applied, then the record is saved like an update (version check, audit
   * action 'transition'). `values` are saved first, as an update by the same user in the
   * same transaction, so a field the transition requires can come with it.
   */
  transition(
    ctx: Ctx,
    object: string,
    id: string,
    name: string,
    /** The version read; undefined runs on the latest version (no conflict check). */
    version: number | undefined,
    /** `for`: on behalf of somebody the caller stands in for today (D-255). */
    /** `system`: by code of the app: over the latest state, with any `values`. */
    opts?: { now?: Date; values?: Input; for?: string; system?: boolean },
  ): Promise<Doc>;
  /**
   * Replaces a record that went on with a corrected one (D-250): a copy in the initial state,
   * named after it (PO-1 -> PO-1-1), with `values` on top. The two point at each other, and the
   * old one can no longer be changed. Who comes second gets DA018 with the name of the first's.
   */
  amend(
    ctx: Ctx,
    object: string,
    id: string,
    /** The version read; undefined corrects the latest version. */
    version: number | undefined,
    opts?: { now?: Date; values?: Input },
  ): Promise<Doc>;
  /** Transitions from the record's current state, each with what blocks it for `ctx`. */
  transitions(ctx: Ctx, object: string, id: string): Promise<TransitionOption[]>;
  /** Audit entries of a record, newest first; deleted records keep their history. */
  history(ctx: Ctx, object: string, id: string, opts?: { limit?: number }): Promise<AuditEntry[]>;
}

/** A transition as offered to a user: allowed when nothing blocks it. */
export interface TransitionOption {
  name: string;
  label: Record<string, string>;
  to: string;
  allowed: boolean;
  /** Codes: DV015 state, PE001 role, DV016 condition, DV017 required field, DV027 others,
   * DV031 a second person. */
  blockers: {
    code: 'DV015' | 'DV016' | 'DV017' | 'DV027' | 'DV031' | 'PE001';
    target: string;
    message: string;
  }[];
  /** People the caller stands in for today who could run it when the caller cannot (D-255). */
  for?: Named[];
  /** Set when it needs approvals (D-254): who gave theirs since the last change. */
  approvals?: ApprovalState;
}

export interface ServiceOptions {
  hooks?: Hooks;
  notifier?: Notifier;
  pdf?: PdfRenderer;
  files?: FileStore;
  /** What time it is for rules and hooks, to try another day (faz-39/04). */
  clock?: () => Date;
  /** The hooks that are running already, each of which wrote the next record: whose each was. */
  chain?: readonly string[];
  /** Who reads what is refused: the person whose write ran the hook, though the hook may do more. */
  asker?: Ctx;
}

/** Opens the service again, on the transaction of a write. */
export type OpenRecords = (db: Db, model: SpecModel, opts?: ServiceOptions) => RecordService;
