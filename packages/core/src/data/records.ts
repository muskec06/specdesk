// SPDX-License-Identifier: AGPL-3.0-or-later
import { rollupsOf } from '@specdesk/spec';
import { fillCopies, follow } from './copies.js';
import { joinFar } from './far.js';
import { recount, recountRecords } from './rollups.js';
import { Same, changedSince, same } from './same.js';
import {
  amendBlocker,
  amendValues,
  approvalsNeeded,
  isLocked,
  isReplaced,
  notByNamed,
  notByRan,
  transitionBlockers,
  transitionsFrom,
  transitionValues,
  type Blocker,
  type Field,
  type HookEvent,
  type ObjectDef,
  type Operation,
  type SpecModel,
  type Transition,
  fillFilter,
  filterRef,
  filterRefs,
  filterTerms,
  hiddenFields,
  brokenChecks,
  checkText,
  mayReadField,
  mayWriteField,
  modelFor,
  nearOrFar,
  systemFilterFields,
  linkFilterField,
  localDate,
  EMAIL_ON_CREATE,
} from '@specdesk/spec';
import {
  HookError,
  HookFailure,
  type HookContext,
  type HookDoc,
  type Hooks,
  type PdfRenderer,
} from '../hooks/types.js';
import { createHookCalls } from '../hooks/calls.js';
import { hookRecords } from '../hooks/records.js';
import { ident, join, sql, unsafeRaw, type Identifier, type Sql } from '../db/sql.js';
import { createNotifier, membersWithRole, noticeUsers, type Notifier } from '../notify/notify.js';
import { inLang, saidTitle, titleRefs } from '../notify/title.js';
import { memberView } from './record-access.js';
import { queueEmails } from '../notify/emails.js';
import { queueWebhooks } from '../notify/webhook.js';
import type { Db, Row } from '../db/types.js';
import { storeWithNames } from './renames.js';
import { createFileService } from '../files/service.js';
import type { FileStore } from '../files/store.js';
import { toPhysical, type PhysicalSchema, type Table } from '../schema/physical.js';
import {
  AGGREGATE_GROUPS,
  POINTS,
  STACK_PARTS,
  type AggregateGroup,
  type AggregateQuery,
  type AggregateRow,
} from './aggregate.js';
import {
  diffRecords,
  readAudit,
  whoRan,
  writeAudit,
  type AuditAction,
  type AuditEntry,
} from './audit.js';
import { DataError } from './errors.js';
import { publishLive, rowOf } from '../live/live.js';
import { correctedName, recordName } from './naming.js';
import {
  LIST_LIMIT,
  parseQuery,
  queryableFields,
  type Condition,
  type ListQuery,
} from './query.js';
import { condition, escapeLike, groupKey, rowCondition } from './conditions.js';
import { linkedCondition } from './linked.js';
import {
  access,
  checkLimits,
  demand,
  historyAccess,
  seesHistory,
  withinLimits,
  type Access,
} from './permissions.js';
import {
  forgetApprovals,
  giveApproval,
  readApprovals,
  tally,
  type ApprovalState,
} from './approvals.js';
import { ruleTitle } from './notices.js';
import { oldNames } from './old-names.js';
import { representedBy, withStandIns, type Named, type Represented } from './stand-ins.js';
import { isUuid, uuidv7 } from './uuid.js';
import { computePlan, computeRows, computeTop, hasComputed, rowWorkedOut } from './compute.js';
import {
  fitsPattern,
  patternText,
  ValidationError,
  validateRecord,
  type FieldIssue,
  type LinkRef,
  type Validated,
  type WriteOptions,
  checkValue,
} from './validate.js';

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
  remove(ctx: Ctx, object: string, id: string, version?: number): Promise<void>;
  /**
   * Brings a deleted record back as it was (D-227), for who may delete and read it. Every
   * clash is named at once: a unique value or name taken meanwhile (DV023), a linked record
   * deleted after this one (DV024).
   */
  restore(ctx: Ctx, object: string, id: string): Promise<Doc>;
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
    opts?: { now?: Date; values?: Input; for?: string },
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

const BLOCKER_CODES = {
  state: 'DV015',
  if: 'DV016',
  require: 'DV017',
  role: 'PE001',
  approval: 'DV027',
  not_by: 'DV031',
} as const;

function blockerOut(object: string, b: Blocker): TransitionOption['blockers'][number] {
  return {
    code: BLOCKER_CODES[b.kind],
    target: b.field === undefined ? object : `${object}.${b.field}`,
    message: b.message,
  };
}

const HIDDEN = new Set(['tenant_id', 'deleted_at', 'parent_id']);

const physicals = new WeakMap<SpecModel, PhysicalSchema>();
/** Whether a role sees only some of the records, so that each has to be asked for. */
const someRows = (def: ObjectDef): boolean =>
  Object.values(def.permissions).some((p) => p.only !== undefined || p.where !== undefined);

/** The physical schema of a model, built once (hooks create services per write). */
export function physicalOf(model: SpecModel): PhysicalSchema {
  let p = physicals.get(model);
  if (!p) physicals.set(model, (p = toPhysical(model)));
  return p;
}

interface ObjectInfo {
  def: ObjectDef;
  table: Table;
  /** Writable scalar fields of the parent table. */
  fields: Set<string>;
  /** Table field name → child table. */
  children: Map<string, Table>;
}

/** The records whose history the caller sees (D-195), as a condition; undefined: all. */
function historyOf(ctx: Ctx, o: ObjectInfo, col?: (field: string) => Sql | Identifier) {
  const conds = historyAccess(o.def, ctx.roles).map((a) =>
    rowCondition(o.def, o.table, a, { userId: ctx.userId }, col),
  );
  return conds.includes(undefined) ? undefined : join(conds as Sql[], ' OR ');
}

/** A filter as people read it: `customer=Acme Ltd`, not `customer=Acme%20Ltd`. */
function plainFilter(filter: string): string {
  try {
    return decodeURIComponent(filter);
  } catch {
    return filter;
  }
}

/** The links of a stored record, its child rows included, as `<object>:<id>`. */
function storedLinks(def: ObjectDef, doc: Doc): Set<string> {
  const out = new Set<string>();
  const scan = (fields: readonly Field[], row: Record<string, unknown>) => {
    for (const f of fields) {
      const v = row[f.name];
      if (f.type === 'link' && typeof v === 'string') out.add(`${f.to}:${v}`);
      if (f.type === 'table' && Array.isArray(v))
        for (const r of v as Record<string, unknown>[]) scan(f.fields ?? [], r);
    }
  };
  scan(def.fields, doc);
  return out;
}

/** CRUD over the tables of an app, derived from its spec (D-018..D-020). */
export function createRecordService(
  db: Db,
  model: SpecModel,
  opts: {
    hooks?: Hooks;
    notifier?: Notifier;
    pdf?: PdfRenderer;
    files?: FileStore;
    /** What time it is for rules and hooks, to try another day (faz-39/04). */
    clock?: () => Date;
  } = {},
): RecordService {
  const setup = opts;
  const clock = opts.clock ?? (() => new Date());
  const notifier = opts.notifier ?? createNotifier();
  const may = (ctx: Ctx, def: ObjectDef, op: Operation) => {
    checkLimits(ctx, def.name, op);
    return demand(def, ctx.roles, op);
  };
  /** What the caller may read of an object they reach through a link; a key's limits hold too. */
  const readOf = (ctx: Ctx, def: ObjectDef): Access =>
    withinLimits(ctx, def.name, 'read') ? access(def, ctx.roles, 'read') : 'none';
  const physical: PhysicalSchema = physicalOf(model);
  const S = physical.schema;
  const app = model.app.name;
  const audit = async (
    tx: Db,
    ctx: Ctx,
    object: string,
    recordId: string,
    action: AuditAction,
    before: Row | undefined,
    after: Row | undefined,
    transition?: string,
    /** The row of a delete, which the audit entry does not carry. */
    gone?: Row,
  ): Promise<void> => {
    await writeAudit(tx, {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      app,
      object,
      recordId,
      action,
      ...(transition === undefined ? {} : { transition }),
      ...(ctx.proposal ? { proposalId: ctx.proposal } : {}),
      ...(ctx.behalf ? { behalfOf: ctx.behalf } : {}),
      ...(ctx.import ? { importId: ctx.import } : {}),
      changes: diffRecords(info(object).def, before, after),
    });
    // An approval is not the transition it is for.
    const event = action === 'approval' ? action : (transition ?? action);
    await publishLive(tx, {
      tenant: ctx.tenantId,
      app,
      object,
      id: recordId,
      kind: 'record',
      action: event,
      by: ctx.userId ?? null,
      ...(await rowOf(tx, info(object).def, [after, before, gone])),
    });
    // Webhooks (faz-11/02) are queued with the change: sent only if it commits.
    if (model.app.webhooks?.length)
      await queueWebhooks(tx, model, {
        tenantId: ctx.tenantId,
        object,
        event,
        id: recordId,
        ...(after ? { record: after } : {}),
      });
  };
  const objects = new Map<string, ObjectInfo>();
  for (const t of physical.tables) {
    if (t.parent) continue;
    objects.set(t.name, {
      def: model.objects.find((o) => o.name === t.name)!,
      table: t,
      fields: new Set(t.columns.filter((c) => !c.system).map((c) => c.name)),
      children: new Map(
        physical.tables.filter((c) => c.parent?.table === t.name).map((c) => [c.parent!.field, c]),
      ),
    });
  }

  const info = (object: string): ObjectInfo => {
    const o = objects.get(object);
    if (!o) throw new DataError(object, 'DA001', `object '${object}' is not in the spec`);
    return o;
  };
  const ref = (t: Table): Sql => sql`${ident(S, t.name)}`;
  /** Row condition for an access level (D-195), appended to a WHERE. */
  const rowScope = (ctx: Ctx, o: ObjectInfo, a: Access): Sql => {
    const c = rowCondition(o.def, o.table, a, { userId: ctx.userId });
    return c ? sql` AND ${c}` : sql``;
  };
  /**
   * A record just written must meet the `where` rule that let the caller write it (PE004), so
   * nobody creates a record in, or moves one to, rows outside their rule.
   */
  async function checkRowRule(tx: Db, ctx: Ctx, o: ObjectInfo, id: string, op: Operation) {
    const a = access(o.def, ctx.roles, op);
    if (typeof a === 'string' || a.every((x) => x.where === undefined)) return;
    const [row] = await tx.query(
      sql`SELECT id FROM ${ref(o.table)} WHERE id = ${id}${rowScope(ctx, o, a)}`,
    );
    if (!row)
      throw new DataError(
        o.def.name,
        'PE004',
        `the record would be outside the rows you may ${op}`,
        { hint: `your rule: ${a.flatMap((x) => x.where ?? []).join(' or ')}` },
      );
  }
  /** The object as the caller sees it: without the fields they cannot read (D-196). */
  const seenBy = (ctx: Ctx, def: ObjectDef): ObjectDef =>
    modelFor(model, ctx.roles).objects.find((x) => x.name === def.name)!;
  /** Drops the fields the caller cannot read from records on their way out. */
  const shownTo = (ctx: Ctx, def: ObjectDef): (<T extends Row>(doc: T) => T) => {
    const hidden = new Set(hiddenFields(def, ctx.roles));
    if (!hidden.size) return (doc) => doc;
    return (doc) =>
      Object.fromEntries(Object.entries(doc).filter(([k]) => !hidden.has(k))) as typeof doc;
  };
  /** Fields the caller may not set: unknown when they cannot read them, else DV009. */
  const fieldIssues = (ctx: Ctx, def: ObjectDef, input: Input): FieldIssue[] =>
    def.fields.flatMap((f): FieldIssue[] => {
      if (!Object.hasOwn(input, f.name) || mayWriteField(f, ctx.roles)) return [];
      const target = `${def.name}.${f.name}`;
      if (!mayReadField(f, ctx.roles))
        throw new DataError(target, 'DA002', `unknown field '${f.name}'`);
      if (f.readonly || f.computed !== undefined) return []; // reported by the validation
      const message = `'${f.name}' can be set by ${(f.write ?? f.read)!.join(', ')} only`;
      return [{ target, code: 'DV009', message }];
    });
  /** `q=` searches only what the caller may read, whatever the query was parsed with. */
  const searchable = (def: ObjectDef, c: Condition & { op: 'search' }) => ({
    ...c,
    fields: c.fields.filter((f) => f === 'record_name' || def.fields.some((x) => x.name === f)),
  });
  const checkId = (object: string, id: string): void => {
    if (!isUuid(id)) throw new DataError(object, 'DA006', `'${id}' is not a valid id`);
  };

  /** Splits input into parent columns and child row arrays; rejects unknown keys. */
  function split(
    object: string,
    o: ObjectInfo,
    input: Input,
  ): { cols: [string, unknown][]; children: [Table, Input[]][] } {
    const cols: [string, unknown][] = [];
    const children: [Table, Input[]][] = [];
    for (const [k, v] of Object.entries(input)) {
      if (o.fields.has(k)) cols.push([k, v]);
      else if (o.children.has(k)) {
        if (!Array.isArray(v))
          throw new DataError(`${object}.${k}`, 'DA015', `'${k}' must be a list of rows`);
        children.push([o.children.get(k)!, v as Input[]]);
      } else throw new DataError(`${object}.${k}`, 'DA002', `unknown field '${k}'`);
    }
    return { cols, children };
  }

  async function writeChildren(
    tx: Db,
    ctx: Ctx,
    object: string,
    parentId: string,
    t: Table,
    rows: Input[],
  ): Promise<void> {
    const field = t.parent!.field;
    const allowed = new Set(t.columns.filter((c) => !c.system).map((c) => c.name));
    await tx.query(
      sql`DELETE FROM ${ref(t)} WHERE parent_id = ${parentId} AND tenant_id = ${ctx.tenantId}`,
    );
    for (const [i, row] of rows.entries()) {
      const names = ['id', 'tenant_id', 'parent_id', 'idx'];
      const values: unknown[] = [
        isUuid(row['id']) ? row['id'] : uuidv7(),
        ctx.tenantId,
        parentId,
        i,
      ];
      for (const [k, v] of Object.entries(row)) {
        if (k === 'id' || k === 'idx') continue;
        if (!allowed.has(k))
          throw new DataError(`${object}.${field}[${i}].${k}`, 'DA002', `unknown field '${k}'`);
        names.push(k);
        values.push(stored(v));
      }
      await guard(t, `${object}.${field}[${i}]`, () =>
        tx.query(
          sql`INSERT INTO ${ref(t)} (${join(names.map((n) => ident(n)))}) VALUES (${join(values)})`,
        ),
      );
    }
  }

  /** What stands in the way of a restore; `id` is a deleted record, locked by the caller. */
  async function restoreIssues(tx: Db, ctx: Ctx, o: ObjectInfo, id: string): Promise<FieldIssue[]> {
    const object = o.def.name;
    const issues: FieldIssue[] = [];
    // A field the caller cannot read is not named.
    const at = (f: Field, sub?: Field) =>
      mayReadField(f, ctx.roles) && (!sub || mayReadField(sub, ctx.roles))
        ? `${object}.${f.name}${sub ? `.${sub.name}` : ''}`
        : object;
    const readable = (t: ObjectInfo) =>
      rowCondition(t.def, t.table, readOf(ctx, t.def), { userId: ctx.userId }) ?? sql`true`;
    for (const names of [
      ['record_name'],
      ...o.def.fields.filter((f) => f.unique).map((f) => [f.name]),
      ...(o.def.unique ?? []),
    ]) {
      const name = names[0]!;
      const others = amends(o) && name !== 'record_name' ? sql` AND replaced_by IS NULL` : sql``;
      const same = names.map((n) => {
        const col = ident(n);
        return sql` AND ${col} = (SELECT x.${col} FROM ${ref(o.table)} x WHERE x.id = ${id})`;
      });
      const [r] = await tx.query<{ value: unknown; name: string; seen: boolean }>(
        sql`SELECT ${ident(name)} AS value, record_name AS name, (${readable(o)}) AS seen FROM ${ref(o.table)}
          WHERE tenant_id = ${ctx.tenantId} AND deleted_at IS NULL${others}${join(same, '')}`,
      );
      if (!r) continue;
      const f = o.def.fields.find((x) => x.name === name);
      // Several values are not written out: a link would show its id.
      const hidden = names.length > 1 || (f && !mayReadField(f, ctx.roles));
      issues.push({
        target: f ? at(f) : `${object}.record_name`,
        code: 'DV023',
        message: `${hidden ? 'a value' : `'${String(r.value)}'`} is now used by ${r.seen ? r.name : 'another record'}`,
      });
    }
    // A link to a record deleted before this one was there when this one was deleted.
    const own = o.def.fields.map((f) => ({ f, sub: undefined as Field | undefined }));
    const rows = o.def.fields.flatMap((f) => (f.fields ?? []).map((sub) => ({ f, sub })));
    for (const { f, sub } of [...own, ...rows]) {
      const link = sub ?? f;
      const t = link.type === 'link' && link.to ? objects.get(link.to) : undefined;
      if (!t) continue;
      const ids = sub
        ? sql`SELECT c.${ident(sub.name)} FROM ${ref(o.children.get(f.name)!)} c WHERE c.parent_id = ${id}`
        : sql`SELECT x.${ident(f.name)} FROM ${ref(o.table)} x WHERE x.id = ${id}`;
      const gone = await tx.query<{ name: string; seen: boolean }>(
        sql`SELECT record_name AS name, (${readable(t)}) AS seen FROM ${ref(t.table)}
          WHERE tenant_id = ${ctx.tenantId} AND id IN (${ids})
            AND deleted_at > (SELECT x.deleted_at FROM ${ref(o.table)} x WHERE x.id = ${id})
          ORDER BY record_name`,
      );
      for (const r of gone)
        issues.push({
          target: at(f, sub),
          code: 'DV024',
          message: `${r.seen ? `${t.def.name} ${r.name}` : `a ${t.def.name}`} was deleted too`,
        });
    }
    return issues;
  }

  async function read(
    tx: Db,
    ctx: Ctx,
    object: string,
    id: string,
    scope: Sql = sql``,
  ): Promise<Doc | undefined> {
    const o = info(object);
    const [row] = await tx.query(
      sql`SELECT * FROM ${ref(o.table)} WHERE id = ${id} AND tenant_id = ${ctx.tenantId} AND deleted_at IS NULL${scope}`,
    );
    if (!row) return undefined;
    const doc = visible(row) as Doc;
    for (const [field, t] of o.children) {
      const rows = await tx.query(
        sql`SELECT * FROM ${ref(t)} WHERE parent_id = ${id} ORDER BY idx`,
      );
      doc[field] = rows.map((r) => visible(r));
    }
    return doc;
  }

  /** Throws ValidationError for schema issues and for links outside the tenant (DV010). */
  /**
   * Links by key (faz-10/03): a link value that is not an id is looked up in the target's
   * record name, title field and unique fields (case and outer spaces ignored); a user by
   * email among the tenant's active members (faz-17/04c2).
   */
  async function resolveKeys(
    ctx: Ctx,
    object: string,
    def: ObjectDef,
    input: Input,
  ): Promise<{ input: Input; issues: FieldIssue[] }> {
    const issues: FieldIssue[] = [];
    const cache = new Map<string, Promise<{ id: string; name: string }[]>>();
    const lookup = (to: string, key: string) => {
      const k = `${to}\u0000${key.trim().toLowerCase()}`;
      if (!cache.has(k) && to === 'user')
        cache.set(
          k,
          db.query<{ id: string; name: string }>(sql`SELECT u.id, u.email AS name
            FROM sd_core.memberships m JOIN sd_core.users u ON u.id = m.user_id
            WHERE m.tenant_id = ${ctx.tenantId} AND u.active AND m.active
              AND lower(u.email) = ${key.trim().toLowerCase()}`),
        );
      if (!cache.has(k)) {
        const t = objects.get(to)!;
        const cols = [
          'record_name',
          ...seenBy(ctx, t.def)
            .fields.filter((f) => (f.unique || f.name === t.def.title_field) && f.type !== 'table')
            .map((f) => f.name),
        ];
        const v = key.trim().toLowerCase();
        cache.set(
          k,
          db.query<{ id: string; name: string }>(
            sql`SELECT id, record_name AS name FROM ${ref(t.table)} WHERE tenant_id = ${ctx.tenantId} AND deleted_at IS NULL${rowScope(ctx, objects.get(to)!, readOf(ctx, t.def))} AND (${join(
              [...new Set(cols)].map((c) => {
                const hit = sql`lower(trim(${ident(c)}::text)) = ${v}`;
                // A value names the corrected record, not the one it replaced (D-250).
                return amends(t) && c !== 'record_name'
                  ? sql`(${hit} AND replaced_by IS NULL)`
                  : hit;
              }),
              ' OR ',
            )}) ORDER BY record_name LIMIT 6`,
          ),
        );
      }
      return cache.get(k)!;
    };
    const resolve = async (fields: readonly Field[], row: Input, at: string): Promise<Input> => {
      const out: Input = { ...row };
      for (const f of fields) {
        const v = row[f.name];
        if (f.type !== 'link' || typeof v !== 'string' || !v.trim() || isUuid(v)) continue;
        if (!f.to || (f.to !== 'user' && !objects.has(f.to))) continue;
        const hits = await lookup(f.to, v);
        if (hits.length === 1) out[f.name] = hits[0]!.id;
        else
          issues.push(
            hits.length
              ? {
                  target: `${at}.${f.name}`,
                  code: 'DV020',
                  message: `'${v}' matches ${hits.length > 5 ? 'more than 5' : hits.length} ${f.to} records: ${hits
                    .slice(0, 5)
                    .map((h) => `${h.name} (${h.id})`)
                    .join(', ')}`,
                }
              : { target: `${at}.${f.name}`, code: 'DV019', message: `no ${f.to} '${v}'` },
          );
      }
      return out;
    };
    let out = await resolve(def.fields, input, object);
    for (const t of def.fields)
      if (t.type === 'table' && Array.isArray(out[t.name]))
        out = {
          ...out,
          [t.name]: await Promise.all(
            (out[t.name] as Input[]).map((r, i) =>
              r && typeof r === 'object'
                ? resolve(t.fields ?? [], r, `${object}.${t.name}[${i}]`)
                : r,
            ),
          ),
        };
    return { input: out, issues };
  }

  /**
   * Stored links whose filter names a field this write changes (D-194), so that a new
   * customer does not keep the old customer's contact.
   */
  function dependentLinks(def: ObjectDef, checked: Validated, before: Doc): LinkRef[] {
    const { values } = checked;
    const changed = (n: string) =>
      Object.hasOwn(values, n) && String(values[n] ?? '') !== String(before[n] ?? '');
    const out: LinkRef[] = [];
    const add = (f: Field, id: unknown, target: string, row?: Record<string, unknown>) => {
      if (typeof id !== 'string') return;
      out.push({ target, object: f.to!, id, filter: f.filter!, ...(row ? { row } : {}) });
    };
    for (const f of def.fields) {
      if (Object.hasOwn(values, f.name)) continue;
      if (f.type === 'link' && filterRefs(f.filter).some(changed))
        add(f, before[f.name], `${def.name}.${f.name}`);
      const own = new Set(f.fields?.map((c) => c.name));
      for (const c of f.fields ?? [])
        if (c.type === 'link' && filterRefs(c.filter).some((n) => !own.has(n) && changed(n)))
          ((before[f.name] as Record<string, unknown>[] | undefined) ?? []).forEach((row, i) =>
            add(c, row[c.name], `${def.name}.${f.name}[${i}].${c.name}`, row),
          );
    }
    return out;
  }

  /**
   * DV013 in words: `contact Ann does not match customer=Acme`. Only what the caller may read
   * is named: other records keep their id, other fields their `{field}`.
   */
  async function mismatches(
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    links: LinkRef[],
    record: Record<string, unknown>,
  ): Promise<FieldIssue[]> {
    const refsOf = (l: LinkRef) => {
      const table = /^\w+\.(\w+)\[/.exec(l.target)?.[1];
      const parent = def.fields.find((f) => f.name === table);
      return filterRefs(l.filter).map((name) => {
        const own = l.row !== undefined && Object.hasOwn(l.row, name);
        const child = own ? parent?.fields?.find((f) => f.name === name) : undefined;
        const f = child ?? def.fields.find((x) => x.name === name);
        const shown =
          f && mayReadField(f, ctx.roles) && (!child || mayReadField(parent!, ctx.roles));
        return { name, f, value: own ? l.row![name] : record[name], shown };
      });
    };
    const wanted = new Map<string, Set<string>>();
    const want = (object: string | undefined, id: unknown) => {
      if (object === undefined || !isUuid(id)) return;
      wanted.set(object, (wanted.get(object) ?? new Set()).add(id as string));
    };
    for (const l of links) {
      want(l.object, l.id);
      for (const r of refsOf(l)) if (r.shown && r.f?.type === 'link') want(r.f.to, r.value);
    }
    const titles = new Map<string, string>();
    for (const [object, ids] of wanted) {
      const o = objects.get(object);
      if (!o) continue;
      const title = o.def.fields.find((f) => f.name === o.def.title_field);
      const col = title && mayReadField(title, ctx.roles) ? title.name : 'record_name';
      const rows = await tx.query<{ id: string; name: string | null }>(
        sql`SELECT id, coalesce(nullif(${ident(col)}::text, ''), record_name) AS name FROM ${ref(o.table)} WHERE id = ANY(${[...ids]}::uuid[]) AND tenant_id = ${ctx.tenantId}${rowScope(ctx, o, readOf(ctx, o.def))}`,
      );
      for (const r of rows) if (r.name) titles.set(r.id, r.name);
    }
    return links.map((l) => {
      const refs = new Map(refsOf(l).map((r) => [r.name, r]));
      const filter = fillFilter(l.filter!, (n) => {
        const r = refs.get(n);
        if (r?.value === null || r?.value === undefined || r.value === '') return undefined;
        return r.shown ? (titles.get(String(r.value)) ?? r.value) : `{${n}}`;
      });
      return {
        target: l.target,
        code: 'DV013',
        message: `${l.object} ${titles.get(l.id) ?? l.id} does not match ${plainFilter(filter)}`,
      };
    });
  }

  async function checkLinks(
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    checked: Validated,
    before?: Doc,
    now?: Date,
    /** The values come from the spec (a transition), not from the user. */
    trusted = false,
  ): Promise<void> {
    const links = before
      ? [...checked.links, ...dependentLinks(def, checked, before)]
      : checked.links;
    const issues = [...checked.issues];
    const byObject = new Map<string, Set<string>>();
    for (const l of links) {
      if (!byObject.has(l.object)) byObject.set(l.object, new Set());
      byObject.get(l.object)!.add(l.id);
    }
    const found = new Set<string>();
    // Links already stored stay valid for someone who cannot read the linked record.
    const stored = before ? storedLinks(def, before) : new Set<string>();
    for (const [target, ids] of byObject) {
      if (target === 'user') {
        const members = await tx.query<{ id: string }>(
          sql`SELECT user_id AS id FROM sd_core.memberships WHERE tenant_id = ${ctx.tenantId} AND user_id = ANY(${[...ids]}::uuid[])`,
        );
        for (const r of members) found.add(`user:${r.id}`);
        continue;
      }
      const t = objects.get(target);
      if (!t) continue;
      // A user links only what they may read (D-195); fetched values would show the rest.
      const readable = trusted
        ? undefined
        : rowCondition(t.def, t.table, readOf(ctx, t.def), { userId: ctx.userId });
      const offered = new Set(links.flatMap((l) => (l.offered === undefined ? [] : [l.id])));
      const kept = readable
        ? [...ids].filter((id) => stored.has(`${target}:${id}`) || offered.has(id))
        : [];
      const rows = await tx.query<{ id: string }>(
        sql`SELECT id FROM ${ref(t.table)} WHERE id = ANY(${[...ids]}::uuid[]) AND tenant_id = ${ctx.tenantId} AND deleted_at IS NULL${readable ? sql` AND (${readable} OR id = ANY(${kept}::uuid[]))` : sql``}`,
      );
      for (const r of rows) found.add(`${target}:${r.id}`);
    }
    for (const l of links) {
      if (!found.has(`${l.object}:${l.id}`)) {
        issues.push({ target: l.target, code: 'DV010', message: `${l.object} ${l.id} not found` });
      }
    }
    // Link filters (D-067): one query per target and filter, `{field}` filled in (D-194).
    const all = { ...before, ...checked.values };
    const filtered = new Map<string, { filter: string; refs: LinkRef[] }>();
    for (const l of links.flatMap((l) => (l.offered ? [l, { ...l, filter: l.offered }] : [l])))
      if (l.filter !== undefined && found.has(`${l.object}:${l.id}`)) {
        const filter = fillFilter(l.filter, (n) =>
          l.row && Object.hasOwn(l.row, n) ? l.row[n] : all[n],
        );
        const key = `${l.object}?${filter}`;
        const group = filtered.get(key) ?? { filter, refs: [] };
        group.refs.push(l);
        filtered.set(key, group);
      }
    const mismatched: LinkRef[] = [];
    for (const { filter, refs } of filtered.values()) {
      const target = refs[0]!.object;
      const t = objects.get(target)!;
      const q = parseQuery(t.def, new URLSearchParams(filter), {
        userId: ctx.userId,
        now,
      });
      // The spec check refuses such filters (SD044); without it, refuse the link.
      if (Array.isArray(q)) {
        for (const l of refs)
          issues.push({
            target: l.target,
            code: 'DV013',
            message: `filter ${l.filter} cannot be applied: ${q[0]!.message}`,
          });
        continue;
      }
      const conds: Condition[] = [
        ...Object.entries(q.filter ?? {}).map(([field, v]): Condition =>
          v === null ? { field, op: 'null', value: true } : { field, op: 'eq', value: v },
        ),
        ...(q.where ?? []),
      ];
      const where = conds.map((c) =>
        condition(c, t.table.columns.find((x) => x.name === c.field)?.type ?? 'text'),
      );
      const ok = new Set(
        (
          await tx.query<{ id: string }>(
            sql`SELECT id FROM ${ref(t.table)} WHERE id = ANY(${refs.map((r) => r.id)}::uuid[]) AND tenant_id = ${ctx.tenantId}${where.length ? sql` AND ${join(where, ' AND ')}` : sql``}`,
          )
        ).map((r) => r.id),
      );
      for (const l of refs) if (!ok.has(l.id)) mismatched.push(l);
    }
    if (mismatched.length) issues.push(...(await mismatches(tx, ctx, def, mismatched, all)));
    if (issues.length) throw new ValidationError(issues);
  }

  /**
   * Fetched fields (D-067): empty fields with `fetch: <link>.<field>` copy the linked
   * record's value, one query per link of the path and target object. Required fetched fields still empty
   * afterwards are reported.
   */
  async function fillFetched(
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    values: Record<string, unknown>,
    before: Doc | undefined,
  ): Promise<void> {
    const wants: {
      row: Record<string, unknown>;
      field: Field;
      target: string;
      object: string;
      id: unknown;
      /** What is left of the path: more links, then the field. */
      rest: string[];
    }[] = [];
    const empty = (v: unknown) => v === null || v === undefined || v === '';
    const scan = (
      fields: readonly Field[],
      row: Record<string, unknown>,
      base: Record<string, unknown> | undefined,
      prefix: string,
    ) => {
      for (const f of fields) {
        if (f.fetch === undefined || f.live) continue; // live: fillCopies
        const [linkName = '', ...rest] = f.fetch.split('.');
        // On update, only fields whose value or link is being written.
        if (base && !Object.hasOwn(row, f.name) && !Object.hasOwn(row, linkName)) continue;
        const cur = Object.hasOwn(row, f.name) ? row[f.name] : base?.[f.name];
        if (!empty(cur)) continue;
        const link = fields.find((x) => x.name === linkName);
        const id = Object.hasOwn(row, linkName) ? row[linkName] : base?.[linkName];
        wants.push({
          row,
          field: f,
          target: `${prefix}.${f.name}`,
          object: link?.to ?? '',
          id,
          rest,
        });
      }
    };
    scan(def.fields, values, before, def.name);
    for (const f of def.fields)
      if (f.type === 'table' && Array.isArray(values[f.name]))
        (values[f.name] as Record<string, unknown>[]).forEach((row, i) =>
          scan(f.fields ?? [], row, undefined, `${def.name}.${f.name}[${i}]`),
        );
    for (;;) {
      const byObject = new Map<string, typeof wants>();
      for (const w of wants)
        if (w.rest.length && !empty(w.id) && objects.has(w.object))
          byObject.set(w.object, [...(byObject.get(w.object) ?? []), w]);
      if (!byObject.size) break;
      for (const [object, ws] of byObject) {
        const t = objects.get(object)!;
        const cols = [...new Set(ws.map((w) => w.rest[0]!))];
        const rows = await tx.query(
          sql`SELECT id, ${join(cols.map((c) => ident(c)))} FROM ${ref(t.table)} WHERE id = ANY(${ws.map((w) => String(w.id))}::uuid[]) AND tenant_id = ${ctx.tenantId}`,
        );
        const byId = new Map(rows.map((r) => [r['id'] as string, visible(r)]));
        for (const w of ws) {
          const name = w.rest.shift()!;
          const v = byId.get(String(w.id))?.[name];
          if (w.rest.length) {
            w.object = t.def.fields.find((f) => f.name === name)?.to ?? '';
            w.id = v;
          } else if (!empty(v)) w.row[w.field.name] = v;
        }
      }
    }
    const issues = wants
      .filter((w) => w.field.required && empty(w.row[w.field.name]))
      .map((w): FieldIssue => ({
        target: w.target,
        code: 'DV001',
        message: `'${w.field.name}' is required (nothing to fetch from ${w.field.fetch})`,
      }));
    // The source has no pattern of its own, or another one.
    for (const w of wants)
      if (!fitsPattern(w.field, w.row[w.field.name]))
        issues.push({ target: w.target, code: 'DV030', message: patternText(w.field) });
    if (issues.length) throw new ValidationError(issues);
  }

  /** What the last pass over the values of a write worked out (D-382). */
  interface Pass {
    fields: Map<string, { typed: boolean; value: unknown; start: unknown }>;
    tables: Map<string, Record<string, unknown>[]>;
    /** The record as it was then: lines read it. */
    record: Record<string, unknown>;
  }
  const worked = new WeakMap<Record<string, unknown>, Pass>();

  /**
   * Adds computed values to a write (D-066): rows being written get their row fields; parent
   * fields come from the stored record (update) merged with the written values.
   */
  function withComputed(
    ctx: Ctx,
    def: ObjectDef,
    values: Record<string, unknown>,
    before: Doc | undefined,
    now: Date,
  ): void {
    const was = worked.get(values);
    const issues: FieldIssue[] = [];
    /** What was worked out is checked like a typed value. */
    const check = (f: Field, v: unknown, target: string, of?: Field): void => {
      const [, issue] =
        v !== null && v !== undefined
          ? checkValue(f, v, target)
          : f.required
            ? [null, needed(f, target)]
            : [];
      if (!issue) return;
      // Neither the value nor what it comes from is said to who may not read the field.
      if (mayReadField(f, ctx.roles) && (!of || mayReadField(of, ctx.roles))) issues.push(issue);
      else if (!issues.some((i) => i.target === def.name))
        issues.push({
          target: def.name,
          code: 'DV005',
          message: 'a value worked out here is out of its limits; you may not see which',
        });
    };
    const needed = (f: Field, target: string): FieldIssue => ({
      target,
      code: 'DV001',
      message: `'${f.name}' is required (nothing to work it out from: ${f.worked})`,
    });
    const record = { ...before, ...values };
    const { reads } = computePlan(def);
    const tables = new Map<string, Record<string, unknown>[]>();
    for (const f of def.fields) {
      if (f.type !== 'table') continue;
      let rows = values[f.name] as Record<string, unknown>[];
      if (!Array.isArray(rows)) {
        // Lines that read a field of the record follow it, sent or not.
        const kept = before?.[f.name];
        if (!Array.isArray(kept) || !reads.get(f.name)?.some((n) => Object.hasOwn(values, n)))
          continue;
        rows = structuredClone(kept) as Record<string, unknown>[];
        computeRows(def, f.name, rows, now, record, { rows: kept as typeof rows, was: before });
        if (JSON.stringify(rows) === JSON.stringify(kept)) continue;
        values[f.name] = rows;
      }
      // The second time (a hook ran) the rows of the first are those from before.
      const old = was?.tables.get(f.name) ?? (before?.[f.name] as Record<string, unknown>[]);
      computeRows(def, f.name, rows, now, record, {
        rows: old,
        was: was?.tables.has(f.name) ? was.record : before,
      });
      const open = f.fields?.filter((c) => c.worked !== undefined) ?? [];
      if (!open.length) continue;
      tables.set(
        f.name,
        rows.map((r) => ({ ...r })),
      );
      for (const [i, row] of rows.entries())
        for (const [name, { same }] of rowWorkedOut(def, f.name, row, now, record))
          if (same)
            check(
              open.find((c) => c.name === name)!,
              row[name],
              `${def.name}.${f.name}[${i}].${name}`,
              f,
            );
    }
    const doc = { ...before, ...values };
    const open = def.fields.filter((f) => f.worked !== undefined);
    const typed = new Set<string>();
    const pass: Pass['fields'] = new Map();
    for (const { name } of open) {
      // The second time (a hook ran) the value of the first is not one somebody gave.
      const last = was?.fields.get(name);
      const own = Object.hasOwn(values, name);
      const v = values[name];
      const again = last !== undefined && last.value === v;
      if (again ? last.typed : own && v !== null && v !== undefined && v !== '') typed.add(name);
      else doc[name] = again ? last.start : own ? null : (before?.[name] ?? null);
      pass.set(name, { typed: typed.has(name), value: undefined, start: doc[name] });
    }
    Object.assign(values, computeTop(def, doc, now, before && { doc: before, typed }));
    for (const f of open) {
      pass.get(f.name)!.value = values[f.name];
      if (!typed.has(f.name)) check(f, values[f.name], `${def.name}.${f.name}`);
    }
    worked.set(values, { fields: pass, tables, record });
    if (issues.length) throw new ValidationError(issues);
  }

  /** DV029: the rules between fields (D-283), on the record as it is stored now. */
  function askRules(ctx: Ctx, def: ObjectDef, doc: Doc, before: Doc | undefined, now: Date): void {
    if (!def.checks) return;
    const issues = brokenChecks(def, doc, before, now).map((c): FieldIssue => {
      const f = def.fields.find((x) => x.name === c.field);
      return {
        target: f && mayReadField(f, ctx.roles) ? `${def.name}.${c.field}` : def.name,
        code: 'DV029',
        message: checkText(c, model.app.languages?.[0]),
      };
    });
    if (issues.length) throw new ValidationError(issues);
  }

  /** DV029 too: no other record may be there that meets a filter (faz-40/01b). */
  async function askOthers(
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    doc: Doc,
    before: Doc | undefined,
    now: Date,
    step?: string,
  ): Promise<void> {
    const none = (n: string) => (doc[n] ?? '') === '';
    const changed = (n: string) => String(doc[n] ?? '') !== String(before?.[n] ?? '');
    // Where a step led its rules go on: for a value changed there, and for a record that comes back.
    const flow = def.workflow;
    const led = flow?.transitions.filter((s) => s.to === doc[flow.field]).map((s) => s.name) ?? [];
    const asks = (def.guards ?? []).flatMap((g) => {
      const refs = filterRefs(g.where);
      // An empty value breaks no rule.
      if (refs.some(none)) return [];
      const terms = filterTerms(g.where).flatMap((x) => (x.key === undefined ? [] : [x]));
      // One of its own kind that opens again stands where another one may be by now.
      const own =
        g.none === def.name &&
        terms.some((x) => !filterRef(x.value) && changed(x.field.split('.')[0]!));
      const asked = g.on
        ? (step !== undefined && g.on.includes(step)) ||
          ((!before || refs.some(changed)) && g.on.some((s) => led.includes(s)))
        : !before || refs.some(changed) || own;
      if (!asked) return [];
      const t = info(g.none);
      const met = rowCondition(t.def, t.table, [{ where: fillFilter(g.where, (n) => doc[n]) }], {
        now,
      });
      // Of two people at the same moment the second one looks after the first one is done. Two that
      // look for what they have themselves (`room={room}`) wait for each other at the same value;
      // all others at the two objects, whichever of them has the rule.
      const equal = terms.filter((x) => x.op === 'eq' && filterRef(x.value));
      const alike = g.none === def.name && equal.length > 0;
      const key =
        alike && equal.every((x) => filterRef(x.value) === x.field)
          ? [def.name, g.name, ...equal.map((x) => String(doc[x.field]))]
          : [[def.name, g.none].sort()];
      return [
        {
          g,
          t,
          met: met ?? sql`true`,
          key: `none ${JSON.stringify([ctx.tenantId, app, ...key])}`,
          // Only its own state changed: it counts when it meets the filter itself now.
          self: !g.on && before !== undefined && !refs.some(changed),
        },
      ];
    });
    // In one order, so that two saves do not wait for each other.
    for (const key of [...new Set(asks.map((a) => a.key))].sort())
      await guard(info(def.name).table, def.name, () =>
        tx.query(sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`),
      );
    for (const { g, t, met, self } of asks) {
      const there = (id: Sql) =>
        tx.query(sql`SELECT 1 FROM ${ref(t.table)}
        WHERE tenant_id = ${ctx.tenantId} AND deleted_at IS NULL AND ${id}
          AND ${met} LIMIT 1`);
      if (self && !(await there(sql`id = ${doc.id}`)).length) continue;
      // A corrected record counts no more, its correction does.
      const current = amends(t) ? sql` AND replaced_by IS NULL` : sql``;
      const [r] = await there(sql`id <> ${doc.id}${current}`);
      if (!r) continue;
      const f = def.fields.find((x) => x.name === g.field);
      throw new ValidationError([
        {
          target: f && mayReadField(f, ctx.roles) ? `${def.name}.${g.field}` : def.name,
          code: 'DV029',
          message: checkText(g, model.app.languages?.[0]),
        },
      ]);
    }
  }

  /** Runs an object's hooks for one event (D-064) inside the write transaction. */
  async function runHooks(
    tx: Db,
    ctx: Ctx,
    object: string,
    event: HookEvent | `transition:${string}`,
    doc: HookDoc,
    prev?: HookDoc,
  ): Promise<void> {
    const list = hooksFor(object, event);
    if (!list.length) return;
    const transition = event.startsWith('transition:') ? event.slice(11) : undefined;
    const inner = createRecordService(tx, model, opts);
    const sys: Ctx = {
      tenantId: ctx.tenantId,
      ...(ctx.userId === undefined ? {} : { userId: ctx.userId }),
      // A hook of the record it writes refuses to the same person.
      ...(ctx.lang === undefined ? {} : { lang: ctx.lang }),
    };
    // A call the hook does not await still belongs to the write (D-201).
    const calls = createHookCalls();
    const early = transition !== undefined || event === 'before_save';
    const records = hookRecords(
      inner,
      sys,
      calls,
      early && prev ? { object, id: doc['id'] } : undefined,
    );
    const at = clock();
    const hctx: HookContext = {
      tenantId: ctx.tenantId,
      now: at,
      today: localDate(at, model.app.timezone),
      object,
      event: transition === undefined ? (event as HookEvent) : 'transition',
      records,
      fail: (field, code, message) => {
        const text =
          typeof message === 'string'
            ? message
            : (message[ctx.lang ?? ''] ?? inLang(message, model.app.languages?.[0] ?? 'en'));
        throw new HookFailure(`${object}.${field}`, code, text);
      },
      notify: (to, title) => calls.call('ctx.notify', () => notify(to, title)),
    };
    const notify: HookContext['notify'] = async (to, title) => {
      const userIds = 'role' in to ? await membersWithRole(tx, ctx.tenantId, to.role) : [to.user];
      const id = typeof doc['id'] === 'string' ? doc['id'] : undefined;
      await notifier.notify(
        tx,
        {
          tenantId: ctx.tenantId,
          userIds,
          app,
          object,
          ...saidTitle(title, model.app.languages?.[0]),
          ...(id ? { recordId: id, link: `/${object}/${id}` } : {}),
        },
        ctx.userId,
      );
    };
    if (ctx.userId !== undefined) hctx.userId = ctx.userId;
    if (ctx.roles !== undefined) hctx.roles = ctx.roles;
    if (transition !== undefined) hctx.transition = transition;
    const { pdf, files } = opts;
    if (pdf && files)
      hctx.attachPdf = (field, o = {}) =>
        calls.call('ctx.attachPdf', async () => {
          const id = typeof doc['id'] === 'string' ? doc['id'] : undefined;
          if (!id || early)
            throw new Error(
              'ctx.attachPdf needs the saved record: call it in after_save, where prev shows what changed',
            );
          const lang = o.lang ?? 'en';
          const paper = o.paper ?? model.app.paper ?? 'A4';
          const bytes = await pdf(
            tx,
            sys,
            object,
            id,
            o.view ? { view: o.view, lang, paper } : { lang, paper },
          );
          if (!bytes) throw new Error(`no ${object} ${id} to print`);
          // The platform's own file write runs no hooks, so an after_save hook cannot loop.
          const quiet = createRecordService(tx, model, { notifier, clock });
          return createFileService(model, quiet, storeWithNames(tx, files)).upload(
            sys,
            object,
            id,
            field,
            {
              name: o.name ?? `${String(doc['record_name'] ?? id)}.pdf`,
              type: 'application/pdf',
              data: bytes,
            },
          );
        });
    try {
      for (const h of list) {
        try {
          await calls.run(() => h.fn(hctx, doc, prev));
        } catch (e) {
          if (
            e instanceof HookFailure ||
            e instanceof HookError ||
            e instanceof ValidationError ||
            e instanceof DataError
          )
            throw e;
          throw new HookError(h.name, object, hctx.event, e);
        }
      }
    } finally {
      calls.close();
    }
  }

  function hooksFor(object: string, event: HookEvent | `transition:${string}`) {
    const h = opts.hooks?.get(object);
    if (!h) return [];
    if (event.startsWith('transition:')) {
      const t = h.transitions?.[event.slice(11)];
      return t ? [t] : [];
    }
    return h[event as HookEvent] ?? [];
  }

  /** Hooks may leave a Date or nothing in a field. */
  function hookValue(f: Field, v: unknown): unknown {
    if (v === undefined) return null;
    if (!(v instanceof Date) || Number.isNaN(v.getTime())) return v;
    return f.type === 'date' ? v.toISOString().slice(0, 10) : v.toISOString();
  }

  /** Child rows as a hook left them, without the values the platform computes. */
  function hookRows(f: Field, rows: unknown): unknown {
    if (!Array.isArray(rows)) return rows;
    const computed = new Set(f.fields?.filter((c) => c.computed !== undefined).map((c) => c.name));
    return rows.map((row: unknown) =>
      typeof row !== 'object' || row === null
        ? row
        : Object.fromEntries(
            Object.entries(row)
              .filter(([k]) => !computed.has(k))
              .map(([k, v]) => {
                const c = f.fields?.find((x) => x.name === k);
                return [k, c ? hookValue(c, v) : v];
              }),
          ),
    );
  }

  /**
   * before_save (D-064): the hook sees the whole record about to be written; fields it
   * changes are written too (platform write), and computed fields follow. What it changed is
   * checked like any value (type, options, links and their filters; D-198); of a child table
   * the rows it changed or added.
   */
  async function beforeSave(
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    values: Record<string, unknown>,
    before: Doc | undefined,
    now: Date,
    event: 'before_save' | `transition:${string}` = 'before_save',
  ): Promise<void> {
    if (!hooksFor(def.name, event).length) return;
    const doc: HookDoc = structuredClone({ ...before, ...values });
    const snapshot = JSON.stringify(doc);
    await runHooks(tx, ctx, def.name, event, doc, before && structuredClone(before));
    if (JSON.stringify(doc) === snapshot) return;
    const was = JSON.parse(snapshot) as Doc;
    const changed: Record<string, unknown> = {};
    for (const f of def.fields) {
      if (JSON.stringify(doc[f.name]) === JSON.stringify(was[f.name])) continue;
      if (f.type === 'table') changed[f.name] = hookRows(f, doc[f.name]);
      else if (f.computed === undefined && !f.rollup && !f.live)
        changed[f.name] = hookValue(f, doc[f.name]);
    }
    const checked = validateRecord(def, changed, 'update', { system: true, transition: true, now });
    // Rows the hook left alone stay as they are: an old value or link in them must not stop it.
    const kept: string[] = [];
    for (const f of def.fields) {
      const rows = checked.values[f.name];
      if (f.type !== 'table' || !Array.isArray(rows)) continue;
      const old = (was[f.name] as Record<string, unknown>[] | undefined) ?? [];
      const same = new Map(old.map((r) => [JSON.stringify(r), r]));
      (doc[f.name] as unknown[]).forEach((row, i) => {
        const r = same.get(JSON.stringify(row));
        if (!r) return;
        rows[i] = r;
        kept.push(`${def.name}.${f.name}[${i}].`);
      });
    }
    const isKept = (target: string) => kept.some((k) => target.startsWith(k));
    checked.issues = checked.issues.filter((i) => !isKept(i.target));
    checked.links = checked.links.filter(
      (l) =>
        !isKept(l.target) || filterRefs(l.filter).some((n) => Object.hasOwn(checked.values, n)),
    );
    // `was` is the record before the hook: links whose filter names a changed field count too.
    await checkLinks(tx, ctx, def, checked, was, now, true);
    // New rows copy fetched values like the rows a user adds.
    const rows = Object.fromEntries(
      Object.entries(checked.values).filter(
        ([k]) => def.fields.find((f) => f.name === k)?.type === 'table',
      ),
    );
    await fillFetched(tx, ctx, def, rows, was);
    Object.assign(values, checked.values);
    if (hasComputed(def)) withComputed(ctx, def, values, before, now);
  }

  /**
   * The rate of a record of `o` as SQL (D-248): that of its day or the last one before it, in units
   * of the app's currency; null when there is none. Of two for one day the later typed counts.
   */
  function rateOf(ctx: Ctx, o: ObjectInfo, col: (f: string) => Sql) {
    const { field, date } = o.def.currency!;
    const zone = o.def.timezone ?? 'UTC';
    const local = (f: string) => sql`(${col(f)} AT TIME ZONE ${zone})::date`;
    const made = local('created_at');
    const timed = date && o.def.fields.find((f) => f.name === date)?.type === 'datetime';
    const day = date ? sql`coalesce(${timed ? local(date) : col(date)}, ${made})` : made;
    const currency = col(field);
    return {
      currency,
      day,
      foreign: sql`${currency} <> ${model.app.currency ?? ''}`,
      rate: sql`(SELECT sd_r.rate FROM ${ref(info(model.app.rates!).table)} sd_r
        WHERE sd_r.tenant_id = ${ctx.tenantId} AND sd_r.deleted_at IS NULL
          AND sd_r.currency = ${currency} AND sd_r.date <= ${day} AND sd_r.rate > 0
        ORDER BY sd_r.date DESC, sd_r.id DESC LIMIT 1)`,
    };
  }

  /** Trees (object, field, tenant) seen without a loop: no write can make one since. */
  const sound = new Set<string>();

  /**
   * The records of a tree that stand under themselves, from before `checkTree` watched it: they
   * have no top to be found from. Deleted ones count, so a restore cannot bring a loop back.
   */
  async function loopsOf(ctx: Ctx, o: ObjectInfo, field: string): Promise<string[]> {
    const key = `${o.def.name}.${field} ${ctx.tenantId}`;
    if (sound.has(key)) return [];
    const up = ident(field);
    const links = await db.query<{ id: string; up: string }>(
      sql`SELECT id, ${up} AS up FROM ${ref(o.table)}
        WHERE tenant_id = ${ctx.tenantId} AND ${up} IS NOT NULL`,
    );
    const above = new Map(links.map((r) => [r.id, r.up]));
    const seen = new Set<string>();
    const loops: string[] = [];
    for (const id of above.keys()) {
      const path: string[] = [];
      let at: string | undefined = id;
      while (at !== undefined && !seen.has(at)) {
        seen.add(at);
        path.push(at);
        at = above.get(at);
      }
      const start = at === undefined ? -1 : path.indexOf(at);
      if (start >= 0) loops.push(...path.slice(start));
    }
    if (!loops.length) sound.add(key);
    return loops;
  }

  /**
   * No record stands under itself (DV025). Changes of one tree wait for each other, so two people
   * cannot close a loop together; deleted records count, so bringing one back is always fine. A
   * new record cannot close one: nothing links to it yet.
   */
  async function checkTree(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    id: string,
    values: Record<string, unknown>,
    before: Doc | undefined,
  ): Promise<void> {
    for (const f of o.def.fields) {
      const parent = f.tree ? values[f.name] : undefined;
      if (typeof parent !== 'string' || parent === before?.[f.name]) continue;
      const lock = `tree ${app} ${o.def.name}.${f.name} ${ctx.tenantId}`;
      await tx.query(sql`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))`);
      const up = ident(f.name);
      // UNION, not UNION ALL: loops from before the tree view end the walk.
      const [loop] = await tx.query(sql`WITH RECURSIVE above(id) AS (
          SELECT ${parent}::uuid
          UNION
          SELECT r.${up} FROM ${ref(o.table)} r JOIN above a ON r.id = a.id
          WHERE r.${up} IS NOT NULL AND r.tenant_id = ${ctx.tenantId}
        ) SELECT id FROM above WHERE id = ${id}`);
      if (loop)
        throw new ValidationError([
          {
            target: `${o.def.name}.${f.name}`,
            code: 'DV025',
            message: `'${f.name}' would put the record under itself`,
          },
        ]);
    }
  }

  /** Records of the object may be replaced by corrected ones: it has the columns of D-250. */
  const amends = (o: ObjectInfo): boolean => o.def.workflow?.amend !== undefined;

  /** Whether somebody who is stood in for may read the record: nobody does more than they may. */
  async function sees(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    id: string,
    p: Represented,
  ): Promise<boolean> {
    const as: Ctx = { tenantId: ctx.tenantId, userId: p.id, roles: p.roles };
    const a = access(o.def, p.roles, 'read');
    return a !== 'none' && (await read(tx, as, o.def.name, id, rowScope(as, o, a))) !== undefined;
  }

  /** DA019: the state of the record locks it (D-253). Trusted code, such as a hook, still writes. */
  function refuseLocked(ctx: Ctx, o: ObjectInfo, doc: Record<string, unknown>): void {
    if (ctx.roles && isLocked(o.def, doc))
      throw new DataError(
        o.def.name,
        'DA019',
        `locked in state '${String(doc[o.def.workflow!.field])}'`,
      );
  }

  /** The record the caller made under this key; DA020 when the key stands for anything else. */
  async function madeBefore(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    key: string,
  ): Promise<Doc | undefined> {
    const object = o.def.name;
    // Two tries at once: the second one waits for the first one's record.
    await tx.query(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`key ${key}`}, 0))`);
    const [row] = await tx.query<{ mine: boolean }>(sql`SELECT tenant_id = ${ctx.tenantId}
        AND created_by IS NOT DISTINCT FROM ${ctx.userId ?? null}::uuid AS mine
      FROM ${ref(o.table)} WHERE id = ${key}`);
    const doc = row?.mine ? await read(tx, ctx, object, key) : undefined;
    if (doc) return doc;
    const [gone] = row
      ? [row]
      : await tx.query(sql`SELECT id FROM sd_core.audit WHERE tenant_id = ${ctx.tenantId}
          AND app = ${app} AND object = ${object} AND record_id = ${key} LIMIT 1`);
    if (gone) throw new DataError(object, 'DA020', 'this key made a record before');
    return undefined;
  }

  /** DA018: the record can no longer be changed; names the one that took its place. */
  async function replacedError(tx: Db, ctx: Ctx, o: ObjectInfo, by: unknown): Promise<DataError> {
    const [r] = await tx.query<{ name: string }>(
      sql`SELECT record_name AS name FROM ${ref(o.table)} WHERE id = ${by} AND tenant_id = ${ctx.tenantId}`,
    );
    return new DataError(o.def.name, 'DA018', `replaced by ${r?.name ?? 'a corrected record'}`);
  }

  /** Whether the object has fields that count others. */
  const counted = (def: ObjectDef): boolean => rollupsOf(def).length > 0;
  /** Whether other records change values of the object's records without a new version. */
  const moved = (def: ObjectDef): boolean => def.fields.some((f) => f.rollup ?? f.live);
  /** The copies that follow their source (D-284); a hook may have set another link. */
  const copied = (
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    values: Record<string, unknown>,
    before: Doc | undefined,
  ): Promise<void> => fillCopies(tx, model, physical, ctx.tenantId, def, values, before);
  const copiedAgain = async (
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    values: Record<string, unknown>,
    before: Doc | undefined,
    now: Date,
  ): Promise<void> => {
    if (!opts.hooks?.get(def.name) || !def.fields.some((f) => f.live)) return;
    await copied(tx, ctx, def, values, before);
    if (hasComputed(def)) withComputed(ctx, def, values, before, now);
  };
  /** Counts again where the record links to (D-279). */
  const recounts = (
    tx: Db,
    ctx: Ctx,
    object: string,
    before: Row | undefined,
    after: Row | undefined,
  ): Promise<void> =>
    guard(info(object).table, object, () =>
      recount(tx, model, physical, ctx.tenantId, object, [{ before, after }], ctx),
    );

  /**
   * Points a record at the corrected one that takes its place (`to` null: it is gone again). What
   * comes back on a rhythm goes along: the next one is a copy of the record that counts.
   */
  async function setReplaced(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    id: string,
    from: string | null,
    to: string | null,
    version?: number,
  ): Promise<boolean> {
    const object = o.def.name;
    const at = version === undefined ? sql`` : sql` AND version = ${version}`;
    const [row] = await guard(o.table, object, () =>
      tx.query(sql`UPDATE ${ref(o.table)} SET replaced_by = ${to}, version = version + 1,
          updated_at = now(), updated_by = ${ctx.userId ?? null}
        WHERE id = ${id} AND tenant_id = ${ctx.tenantId} AND deleted_at IS NULL
          AND replaced_by IS NOT DISTINCT FROM ${from}::uuid${at} RETURNING *`),
    );
    if (!row) return false;
    // Only one of the two counts.
    await recounts(tx, ctx, object, to ? row : undefined, to ? undefined : row);
    await audit(tx, ctx, object, id, 'amend', { ...row, replaced_by: from }, visible(row));
    if (o.def.repeat)
      await tx.query(sql`UPDATE sd_core.repeats SET record_id = ${to ?? id}
        WHERE tenant_id = ${ctx.tenantId} AND app = ${app} AND object = ${object}
          AND record_id = ${from ?? id}`);
    return true;
  }

  /** Takes the place of the corrected record again, for a restore; what stands in the way. */
  async function reclaim(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    old: string,
    id: string,
  ): Promise<FieldIssue[]> {
    if (await setReplaced(tx, ctx, o, old, null, id)) return [];
    const [r] = await tx.query<{ name: string; by: string | null }>(
      sql`SELECT x.record_name AS name, y.record_name AS by FROM ${ref(o.table)} x
        LEFT JOIN ${ref(o.table)} y ON y.id = x.replaced_by
        WHERE x.id = ${old} AND x.tenant_id = ${ctx.tenantId}`,
    );
    if (!r) return []; // removed for good since
    const target = `${o.def.name}.amends`;
    return [
      r.by
        ? { target, code: 'DV026', message: `${r.name} was replaced by ${r.by} since` }
        : { target, code: 'DV024', message: `${o.def.name} ${r.name} was deleted too` },
    ];
  }

  /** The write half of an insert: links, fetch, compute, hooks, name, rows, audit, after_save. */
  async function create(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    id: string,
    checked: ReturnType<typeof validateRecord>,
    at: Date | undefined,
    /** The record a corrected one replaces. */
    old?: Doc,
  ): Promise<Doc> {
    const object = o.def.name;
    await checkLinks(tx, ctx, o.def, checked, undefined, at);
    await fillFetched(tx, ctx, o.def, checked.values, undefined);
    await copied(tx, ctx, o.def, checked.values, undefined);
    const now = at ?? clock();
    for (const f of rollupsOf(o.def)) checked.values[f.name] = 0; // nothing links to it yet
    if (hasComputed(o.def)) withComputed(ctx, o.def, checked.values, undefined, now);
    await beforeSave(tx, ctx, o.def, checked.values, undefined, now);
    await copiedAgain(tx, ctx, o.def, checked.values, undefined, now);
    const { cols, children } = split(object, o, checked.values);
    const names = [
      'id',
      'tenant_id',
      'record_name',
      'created_by',
      'updated_by',
      ...(old ? ['amends'] : []),
      ...cols.map(([k]) => k),
    ];
    const name = old
      ? o.def.naming === undefined
        ? id
        : await correctedName(old, async (n) => {
            const [r] = await tx.query(sql`SELECT id FROM ${ref(o.table)}
              WHERE tenant_id = ${ctx.tenantId} AND record_name = ${n}`);
            return r !== undefined;
          })
      : await recordName(tx, ctx.tenantId, o.def, checked.values, id, now);
    const values = [
      id,
      ctx.tenantId,
      name,
      ctx.userId ?? null,
      ctx.userId ?? null,
      ...(old ? [old.id] : []),
      ...cols.map(([, v]) => stored(v)),
    ];
    await guard(
      o.table,
      object,
      () =>
        tx.query(
          sql`INSERT INTO ${ref(o.table)} (${join(names.map((n) => ident(n)))}) VALUES (${join(values)})`,
        ),
      unseen(ctx, o.def),
    );
    await checkRowRule(tx, ctx, o, id, 'create');
    for (const [t, rows] of children) await writeChildren(tx, ctx, object, id, t, rows);
    const doc = (await read(tx, ctx, object, id))!;
    askRules(ctx, o.def, doc, undefined, now);
    await askOthers(tx, ctx, o.def, doc, undefined, now);
    await recounts(tx, ctx, object, undefined, doc);
    await audit(tx, ctx, object, id, 'insert', undefined, doc);
    await runHooks(tx, ctx, object, 'after_save', structuredClone(doc));
    // A thousand imported rows are no thousand new customers to write to.
    if (o.def.emails && !old && !ctx.import)
      await queueEmails(
        tx,
        model,
        physical,
        { tenantId: ctx.tenantId, userId: ctx.userId, def: o.def, recordId: id, now },
        EMAIL_ON_CREATE,
      );
    return doc;
  }

  /**
   * The write half of an update (and of a transition): fetch, compute, hooks, UPDATE with
   * the version check, child rows, audit, after_save.
   */
  async function save(
    tx: Db,
    ctx: Ctx,
    o: ObjectInfo,
    object: string,
    id: string,
    values: Record<string, unknown>,
    before: Doc | undefined,
    version: number,
    scope: Sql,
    at: Date | undefined,
    transition?: string,
  ): Promise<Doc> {
    const now = at ?? clock();
    if (before) {
      await fillFetched(tx, ctx, o.def, values, before);
      await copied(tx, ctx, o.def, values, before);
      if (hasComputed(o.def)) withComputed(ctx, o.def, values, before, now);
      if (transition !== undefined)
        await beforeSave(tx, ctx, o.def, values, before, now, `transition:${transition}`);
      await beforeSave(tx, ctx, o.def, values, before, now);
      await copiedAgain(tx, ctx, o.def, values, before, now);
    }
    await checkTree(tx, ctx, o, id, values, before);
    const { cols, children } = split(object, o, values);
    const sets = [
      ...cols.map(([k, v]) => sql`${ident(k)} = ${stored(v)}`),
      sql`version = version + 1`,
      sql`updated_at = now()`,
      sql`updated_by = ${ctx.userId ?? null}`,
    ];
    const done = await guard(
      o.table,
      object,
      () =>
        tx.query(sql`UPDATE ${ref(o.table)} SET ${join(sets)}
            WHERE id = ${id} AND tenant_id = ${ctx.tenantId} AND deleted_at IS NULL AND version = ${version}${scope}
            RETURNING id`),
      unseen(ctx, o.def),
    );
    if (done.length === 0)
      await missingOrConflict(tx, ctx, ref(o.table), object, id, version, scope);
    // A transition is governed by its roles and may move the record out of the caller's rows.
    if (transition === undefined) await checkRowRule(tx, ctx, o, id, 'update');
    for (const [t, rows] of children) await writeChildren(tx, ctx, object, id, t, rows);
    // A hook before the save may have made or changed records that count here.
    if (counted(o.def) && opts.hooks?.get(object))
      await recountRecords(tx, model, physical, ctx.tenantId, o.def, [id], object, ctx);
    const doc = (await read(tx, ctx, object, id))!;
    askRules(ctx, o.def, doc, before, now);
    await askOthers(tx, ctx, o.def, doc, before, now, transition);
    await recounts(tx, ctx, object, before, doc);
    await guard(o.table, object, () =>
      follow(tx, model, physical, ctx.tenantId, object, [{ before, after: doc }], ctx),
    );
    await audit(tx, ctx, object, id, transition ? 'transition' : 'update', before, doc, transition);
    await runHooks(tx, ctx, object, 'after_save', structuredClone(doc), before);
    return doc;
  }

  /** `session.course.name` (D-285): read from the linked records, as far as the caller may. */
  const farOf = (ctx: Ctx, def: ObjectDef, paths: string[], objects: readonly ObjectDef[]) =>
    joinFar(paths, def, {
      objects,
      tableOf: (to) => info(to).table,
      ref,
      tenant: ctx.tenantId,
      scope: (to, colOf) => {
        const t = info(to);
        return rowCondition(t.def, t.table, readOf(ctx, t.def), { userId: ctx.userId }, colOf);
      },
    });

  /**
   * A filter over one or two links (`machine.hall=north`, D-355): records whose linked record is one of
   * those the caller may read and meets it. One they may not read is as empty as no link, as in
   * the groups of a report. Undefined: the field is no link.
   */
  const overLink = (
    ctx: Ctx,
    def: ObjectDef,
    c: Condition,
    colOf: (field: string) => Sql | Identifier = (f) => ident(f),
  ): Sql | undefined => {
    const [link] = c.field.split('.');
    if (link === c.field || !def.fields.some((f) => f.name === link && f.type === 'link'))
      return undefined;
    const f = linkFilterField(modelFor(model, ctx.roles).objects, def, c.field);
    if (!f) throw new DataError(`${def.name}.${c.field}`, 'DA005', `cannot filter on '${c.field}'`);
    return linkedCondition(c, { ...f, app }, colOf, condition, (object) => {
      const t = info(object);
      const scope = rowCondition(t.def, t.table, readOf(ctx, t.def), { userId: ctx.userId });
      return [sql`tenant_id = ${ctx.tenantId}`, sql`deleted_at IS NULL`, ...(scope ? [scope] : [])];
    });
  };

  /** The rows of a list by group (faz-29/03c): choices in their order, links by their name. */
  function groupedList(
    ctx: Ctx,
    o: ObjectInfo,
    def: ObjectDef,
    g: NonNullable<ListQuery['group']>,
    where: Sql[],
    order: Sql[],
  ): Sql {
    const refuse = (why: string) => new DataError(`${o.def.name}.${g.field}`, 'DA005', why);
    const { objects } = modelFor(model, ctx.roles);
    const f = (nearOrFar(objects, def, g.field) ?? systemFilterFields(def)[g.field]) as
      Field | undefined;
    const date = f?.type === 'date' || f?.type === 'datetime';
    if (!f || !['select', 'link', 'bool', 'text', 'int', 'date', 'datetime'].includes(f.type))
      throw refuse(`cannot group by '${g.field}'`);
    if (date !== (g.by !== undefined))
      throw refuse(date ? `'${g.field}' needs a unit, as :month` : `'${g.field}' is no date`);
    const target = objects.find((x) => f.type === 'link' && x.name === f.to);
    const title = target && `${g.field}.${target.title_field ?? 'record_name'}`;
    const named = objects.map((x) => ({
      ...x,
      fields: [...x.fields, { name: 'record_name', type: 'text' } as Field],
    }));
    const far = farOf(ctx, def, title ? [g.field, title] : [g.field], named);
    const at = far.fields.get(g.field) ?? {
      col: sql`${ident('sd_p', g.field)}`,
      type: o.table.columns.find((c) => c.name === g.field)?.type ?? 'text',
    };
    const key = groupKey(at.col, at.type, g.by, o.def.timezone);
    const rank = title
      ? (far.fields.get(title)?.col ?? at.col)
      : g.by
        ? key
        : f.type === 'select'
          ? optionRank(f, at.col)
          : at.col;
    const dir = unsafeRaw(g.desc ? 'DESC' : 'ASC');
    // The order inside a group is that of the list; its place is counted before the joins.
    return sql`SELECT *, row_number() OVER (PARTITION BY sd_key ORDER BY sd_n) AS sd_at,
        count(*) OVER (PARTITION BY sd_key) AS sd_of
      FROM (SELECT sd_p.*, ${key} AS sd_key, ${rank} AS sd_rank
        FROM (SELECT *, row_number() OVER (ORDER BY ${join(order)}) AS sd_n
          FROM ${ref(o.table)} WHERE ${join(where, ' AND ')}) sd_p ${join(far.joins, ' ')}) sd_g
      ORDER BY sd_rank ${dir} NULLS LAST, sd_key NULLS LAST, sd_n`;
  }

  /** Records the caller has an open assignment on. */
  const assignedTo = (ctx: Ctx, object: string, id: Sql): Sql =>
    sql`${id} IN (SELECT record_id FROM sd_core.assignments
      WHERE tenant_id = ${ctx.tenantId} AND app = ${app} AND object = ${object}
        AND user_id = ${ctx.userId ?? null} AND done_at IS NULL AND removed_at IS NULL)`;

  const service: RecordService = {
    async insert(ctx, object, input, opts = {}) {
      if (setup.clock) opts = { now: clock(), ...opts };
      const o = info(object);
      may(ctx, o.def, 'create');
      const { key } = opts;
      if (key !== undefined) checkId(object, key);
      const denied = fieldIssues(ctx, o.def, input);
      const keyed = await resolveKeys(ctx, object, o.def, input);
      const checked = validateRecord(o.def, keyed.input, 'insert', opts);
      // A key that did not resolve reports itself, not as a wrong id.
      const keyTargets = new Set(keyed.issues.map((i) => i.target));
      checked.issues = [
        ...checked.issues.filter((i) => !keyTargets.has(i.target)),
        ...keyed.issues,
        ...denied,
      ];
      if (o.def.workflow) {
        const { field, initial } = o.def.workflow;
        checked.values[field] = initial;
        const state = opts.moved?.state;
        if (state !== undefined) {
          const states = o.def.fields.find((f) => f.name === field)?.options ?? [];
          if (states.some((x) => x.value === state)) checked.values[field] = state;
          else
            checked.issues.push({
              target: `${object}.${field}`,
              code: 'DV006',
              message: `'${state}' is not an option of '${field}'`,
            });
        }
        // Required, and nobody but the platform can give it.
        if (input[field] === undefined)
          checked.issues = checked.issues.filter(
            (i) => i.code !== 'DV001' || i.target !== `${object}.${field}`,
          );
      }
      for (const [field, where] of Object.entries(opts.offers ?? {}))
        for (const l of checked.links) if (l.target === `${object}.${field}`) l.offered = where;
      return db.transaction(async (tx) => {
        const made = key === undefined ? undefined : await madeBefore(tx, ctx, o, key);
        const doc =
          made ?? (await create(tx, ctx, o, key ?? opts.moved?.id ?? uuidv7(), checked, opts.now));
        return shownTo(ctx, o.def)(doc);
      });
    },

    async get(ctx, object, id) {
      const o = info(object);
      const scope = rowScope(ctx, o, may(ctx, o.def, 'read'));
      checkId(object, id);
      const doc = await read(db, ctx, object, id, scope);
      return doc && shownTo(ctx, o.def)(doc);
    },

    async update(ctx, object, id, patch, opts = {}) {
      if (setup.clock) opts = { now: clock(), ...opts };
      const o = info(object);
      const scope = rowScope(ctx, o, may(ctx, o.def, 'update'));
      checkId(object, id);
      if (opts.keepSame) {
        let was: Doc | undefined;
        try {
          return await db.transaction(async (tx) => {
            const inner = createRecordService(tx, model, setup);
            was = await inner.get(ctx, object, id);
            const mark = uuidv7();
            const now = await inner.update(ctx, object, id, patch, { ...opts, keepSame: false });
            // A hook may have changed what the caller does not see: the history says it.
            if (was && same(was, now) && !(await changedSince(tx, ctx, app, object, id, mark)))
              throw new Same();
            return now;
          });
        } catch (e) {
          if (e instanceof Same) return was!;
          throw e;
        }
      }
      const { version, ...rest } = patch;
      const denied = fieldIssues(ctx, o.def, rest);
      const keyed = await resolveKeys(ctx, object, o.def, rest);
      const checked = validateRecord(o.def, keyed.input, 'update', opts);
      // A key that did not resolve reports itself, not as a wrong id.
      const keyTargets = new Set(keyed.issues.map((i) => i.target));
      checked.issues = [
        ...checked.issues.filter((i) => !keyTargets.has(i.target)),
        ...keyed.issues,
        ...denied,
      ];
      return db.transaction(async (tx) => {
        // Waits for whoever is saving the record, then writes over what they saved.
        // No stronger lock: saves that only link to the record go on (they would deadlock).
        // One with counts or copies that follow is held as well: they may change without a new version.
        if (opts.latest || moved(o.def))
          await guard(o.table, object, () =>
            tx.query(sql`SELECT id FROM ${ref(o.table)}
              WHERE id = ${id} AND tenant_id = ${ctx.tenantId} FOR NO KEY UPDATE`),
          );
        const before = await read(tx, ctx, object, id, scope);
        if (before && isReplaced(before))
          throw await replacedError(tx, ctx, o, before['replaced_by']);
        if (before && !opts.unlock) refuseLocked(ctx, o, before);
        await checkLinks(tx, ctx, o.def, checked, before, opts.now);
        const doc = await save(
          tx,
          ctx,
          o,
          object,
          id,
          checked.values,
          before,
          opts.latest ? (before?.version ?? 0) : version,
          scope,
          opts.now,
        );
        return shownTo(ctx, o.def)(doc);
      });
    },

    async transition(caller, object, id, name, version, topts = {}) {
      let ctx = caller;
      const o = info(object);
      const t = o.def.workflow?.transitions.find((x) => x.name === name);
      if (!t)
        throw new DataError(object, 'DA007', `'${name}' is not a transition of ${object}`, {
          hint: o.def.workflow
            ? `transitions: ${o.def.workflow.transitions.map((x) => x.name).join(', ')}`
            : `${object} has no workflow`,
        });
      checkLimits(ctx, object, 'update');
      const scope = rowScope(ctx, o, may(ctx, o.def, 'read'));
      checkId(object, id);
      const now = topts.now ?? clock();
      const { values: input } = topts;
      if (input && Object.keys(input).length)
        return db.transaction(async (tx) => {
          const inner = createRecordService(tx, model, opts);
          const before = await read(tx, ctx, object, id, scope);
          if (!before) throw new DataError(object, 'DA003', `record ${id} not found`);
          // Out of a locked state only with what this transition asks for.
          if (!Object.keys(input).every((k) => t.require?.includes(k)))
            refuseLocked(ctx, o, before);
          // Nobody writes their own name out of the way in the same call (D-318).
          const at = { tenantId: ctx.tenantId, app, object, recordId: id };
          const ran = await whoRan(tx, at, notByRan(o.def, t), notByNamed(o.def, t));
          // Nor that of the one they stand in for, which is looked at below.
          const actor = { ...ctx, ran, behalf: topts.for ?? ctx.behalf };
          const same = transitionBlockers(o.def, t, before, actor, now).find(
            (b) => b.kind === 'not_by',
          );
          if (same)
            throw new ValidationError([{ target: object, code: 'DV031', message: same.message }]);
          const saved = await inner.update(
            ctx,
            object,
            id,
            { ...input, version: version ?? before.version },
            { now, unlock: true },
          );
          return inner.transition(ctx, object, id, name, saved.version, {
            now,
            ...(topts.for === undefined ? {} : { for: topts.for }),
          });
        });
      return db.transaction(async (tx) => {
        // Two people who approve at once: the second one sees the first one's.
        if (((t.approvals || t.notBy) && ctx.roles) || moved(o.def))
          await tx.query(sql`SELECT id FROM ${ref(o.table)}
            WHERE id = ${id} AND tenant_id = ${ctx.tenantId} FOR NO KEY UPDATE`);
        const before = await read(tx, ctx, object, id, scope);
        if (!before) throw new DataError(object, 'DA003', `record ${id} not found`);
        if (topts.for !== undefined) {
          const day = localDate(now, model.app.timezone);
          const [p] = await representedBy(tx, ctx.tenantId, ctx.userId, day, topts.for);
          if (!p || !(await sees(tx, ctx, o, id, p)))
            throw new DataError(object, 'PE001', 'you do not stand in for that person here today');
          ctx = { ...ctx, roles: p.roles, behalf: p.id };
        }
        if (version !== undefined && before.version !== version)
          throw new DataError(
            object,
            'DA004',
            `record ${id} is at version ${before.version}, not ${version}`,
          );
        const at = { tenantId: ctx.tenantId, app, object, recordId: id };
        const ran = await whoRan(tx, at, notByRan(o.def, t), notByNamed(o.def, t));
        const blockers = transitionBlockers(o.def, t, before, { ...ctx, ran }, now).map((b) =>
          blockerOut(object, b),
        );
        const denied = blockers.find((b) => b.code === 'PE001');
        if (denied) throw new DataError(object, 'PE001', denied.message);
        if (blockers.length)
          throw new ValidationError(
            blockers.map((b) => ({
              target: b.target,
              code: b.code as 'DV015',
              message: b.message,
            })),
          );
        const need = ctx.roles && approvalsNeeded(o.def, t, before, ctx, now);
        if (need) {
          const given = await readApprovals(tx, at, before.version, t.name);
          const standsAt = tally(t, need, given, ctx);
          if (standsAt.blocker)
            throw new ValidationError([
              { target: object, code: 'DV027', message: standsAt.blocker.message },
            ]);
          if (!standsAt.last) {
            await giveApproval(tx, at, before.version, t, ctx);
            await audit(tx, ctx, object, id, 'approval', undefined, undefined, t.name);
            const after = await readApprovals(tx, at, before.version, t.name);
            return {
              ...shownTo(caller, o.def)(before),
              _approvals: tally(t, need, after, ctx).state,
            };
          }
          await forgetApprovals(tx, at);
        }
        const values = transitionValues(o.def, t, before, ctx, now);
        const checked = validateRecord(o.def, values, 'update', {
          system: true,
          transition: true,
          now,
        });
        await checkLinks(tx, ctx, o.def, checked, before, now, true);
        const doc = await save(
          tx,
          ctx,
          o,
          object,
          id,
          checked.values,
          before,
          version ?? before.version,
          sql``,
          now,
          t.name,
        );
        if (o.def.emails)
          await queueEmails(
            tx,
            model,
            physical,
            { tenantId: ctx.tenantId, userId: ctx.userId, def: o.def, recordId: id, now },
            t.name,
          );
        for (const rule of t.notify ?? []) {
          const userIds = await withStandIns(
            tx,
            ctx.tenantId,
            await noticeUsers(tx, ctx.tenantId, o.def, doc, rule.to),
            localDate(now, model.app.timezone),
          );
          // A linked record says its title only to who may read it: each by themselves then.
          const links = titleRefs(rule.title).some((n) =>
            o.def.fields.some((f) => f.name === n.split('.')[0] && f.type === 'link'),
          );
          // Who may not open the record hears nothing of it, as with reminders.
          const told: string[] = [];
          const seen = new Map<string, HookDoc>();
          for (const u of userIds) {
            const view =
              links || someRows(o.def)
                ? await memberView(tx, model, ctx, o.def, id, { id: u })
                : undefined;
            if (view) seen.set(u, view.doc);
            else if (links || someRows(o.def)) continue;
            told.push(u);
          }
          if (!told.length) continue;
          for (const to of links ? told.map((u) => [u]) : [told])
            await notifier.notify(
              tx,
              {
                tenantId: ctx.tenantId,
                userIds: to,
                app,
                object,
                recordId: id,
                ...(await ruleTitle(
                  tx,
                  model,
                  ctx,
                  o.def,
                  links ? seen.get(to[0]!)! : doc,
                  rule.title,
                  links ? to[0] : '',
                )),
                link: `/${object}/${id}`,
              },
              ctx.userId,
            );
        }
        return shownTo(caller, o.def)(doc);
      });
    },

    async amend(ctx, object, id, version, aopts = {}) {
      if (setup.clock) aopts = { now: clock(), ...aopts };
      const o = info(object);
      if (!amends(o))
        throw new DataError(object, 'DA017', `${object} has no workflow.amend`, {
          hint: 'let a role correct closed records with workflow.amend in the spec',
        });
      const input = aopts.values ?? {};
      may(ctx, o.def, 'create');
      const scope = rowScope(ctx, o, may(ctx, o.def, 'read'));
      checkId(object, id);
      const denied = fieldIssues(ctx, o.def, input);
      const keyed = await resolveKeys(ctx, object, o.def, input);
      return db.transaction(async (tx) => {
        const old = await read(tx, ctx, object, id, scope);
        if (!old) throw new DataError(object, 'DA003', `record ${id} not found`);
        if (isReplaced(old)) throw await replacedError(tx, ctx, o, old['replaced_by']);
        const why = amendBlocker(o.def, old, ctx);
        if (why) throw new DataError(object, why.kind === 'role' ? 'PE001' : 'DA017', why.message);
        const checked = validateRecord(
          o.def,
          { ...amendValues(o.def, old), ...keyed.input },
          'insert',
          aopts.now ? { now: aopts.now } : {},
        );
        const keyTargets = new Set(keyed.issues.map((i) => i.target));
        checked.issues = [
          ...checked.issues.filter((i) => !keyTargets.has(i.target)),
          ...keyed.issues,
          ...denied,
        ];
        checked.values[o.def.workflow!.field] = o.def.workflow!.initial;
        const next = uuidv7();
        // First: it waits for whoever corrects the record too, and it frees the unique values.
        if (!(await setReplaced(tx, ctx, o, id, null, next, version ?? old.version))) {
          const now = await read(tx, ctx, object, id, scope);
          if (now && isReplaced(now)) throw await replacedError(tx, ctx, o, now['replaced_by']);
          await missingOrConflict(tx, ctx, ref(o.table), object, id, version ?? old.version, scope);
        }
        return shownTo(ctx, o.def)(await create(tx, ctx, o, next, checked, aopts.now, old));
      });
    },

    async transitions(ctx, object, id) {
      const o = info(object);
      const scope = rowScope(ctx, o, may(ctx, o.def, 'read'));
      checkId(object, id);
      const doc = await read(db, ctx, object, id, scope);
      if (!doc) throw new DataError(object, 'DA003', `record ${id} not found`);
      const now = clock();
      const at = { tenantId: ctx.tenantId, app, object, recordId: id };
      const steps = o.def.workflow?.transitions.filter((t) =>
        t.from.includes(String(doc[o.def.workflow!.field])),
      );
      const ran = await whoRan(
        db,
        at,
        [...new Set(steps?.flatMap((t) => notByRan(o.def, t)))],
        [...new Set(steps?.flatMap((t) => notByNamed(o.def, t)))],
      );
      const list = transitionsFrom(o.def, doc, { ...ctx, ran }, now);
      const given = list.some((x) => x.transition.approvals)
        ? await readApprovals(db, at, doc.version)
        : [];
      /** What stops `who`, and the approvals so far. */
      const stand = (t: Transition, blockers: Blocker[], who: Ctx) => {
        const need = approvalsNeeded(o.def, t, doc, who, now);
        const own = given.filter((g) => g.transition === t.name);
        const count = need && tally(t, need, own, who);
        // Who may not run it anyway is not told to wait for others.
        const all =
          count && count.blocker && !blockers.some((b) => b.kind === 'role' || b.kind === 'not_by')
            ? [...blockers, count.blocker]
            : blockers;
        return { all, ...(count ? { approvals: count.state } : {}) };
      };
      const people: Represented[] = [];
      if (ctx.roles && !ctx.agent)
        for (const p of await representedBy(
          db,
          ctx.tenantId,
          ctx.userId,
          localDate(now, model.app.timezone),
        ))
          if (await sees(db, ctx, o, id, p)) people.push(p);
      return list.map(({ transition: t, blockers }) => {
        const { all, approvals } = stand(t, blockers, ctx);
        const others = all.length
          ? people.filter((p) => {
              const who: Ctx = { ...ctx, roles: p.roles, behalf: p.id };
              return !stand(t, transitionBlockers(o.def, t, doc, { ...who, ran }, now), who).all
                .length;
            })
          : [];
        return {
          name: t.name,
          label: t.label,
          to: t.to,
          allowed: all.length === 0,
          blockers: all.map((b) => blockerOut(object, b)),
          ...(others.length
            ? { for: others.map((p) => ({ id: p.id, email: p.email, name: p.name })) }
            : {}),
          ...(approvals ? { approvals } : {}),
        };
      });
    },

    async remove(ctx, object, id, version) {
      const o = info(object);
      const scope = rowScope(ctx, o, may(ctx, o.def, 'delete'));
      checkId(object, id);
      const versionCheck = version === undefined ? sql`` : sql` AND version = ${version}`;
      await db.transaction(async (tx) => {
        const hooked = opts.hooks?.get(object);
        const doc =
          hooked?.before_delete || hooked?.after_delete
            ? await read(tx, ctx, object, id, scope)
            : undefined;
        if (doc) await runHooks(tx, ctx, object, 'before_delete', structuredClone(doc));
        const done =
          await tx.query(sql`UPDATE ${ref(o.table)} SET deleted_at = now(), version = version + 1,
            updated_at = now(), updated_by = ${ctx.userId ?? null}
          WHERE id = ${id} AND tenant_id = ${ctx.tenantId} AND deleted_at IS NULL${versionCheck}${scope} RETURNING *`);
        if (done.length === 0)
          await missingOrConflict(tx, ctx, ref(o.table), object, id, version, scope);
        if (isReplaced(done[0]!)) throw await replacedError(tx, ctx, o, done[0]!['replaced_by']);
        refuseLocked(ctx, o, done[0]!);
        await recounts(tx, ctx, object, done[0], undefined);
        await audit(tx, ctx, object, id, 'delete', undefined, undefined, undefined, done[0]);
        // The record this one corrected counts again.
        if (amends(o) && typeof done[0]!['amends'] === 'string')
          await setReplaced(tx, ctx, o, done[0]!['amends'], id, null);
        if (doc) await runHooks(tx, ctx, object, 'after_delete', structuredClone(doc));
      });
    },

    async restore(ctx, object, id) {
      const o = info(object);
      const scope = sql`${rowScope(ctx, o, may(ctx, o.def, 'delete'))}${rowScope(ctx, o, may(ctx, o.def, 'read'))}`;
      checkId(object, id);
      return db.transaction(async (tx) => {
        const [row] = await tx.query(
          sql`SELECT * FROM ${ref(o.table)} WHERE id = ${id} AND tenant_id = ${ctx.tenantId} AND deleted_at IS NOT NULL${scope} FOR UPDATE`,
        );
        if (!row) throw new DataError(object, 'DA003', `no deleted record ${id}`);
        const issues = [
          ...(typeof row['amends'] === 'string'
            ? await reclaim(tx, ctx, o, row['amends'], id)
            : []),
          ...(await restoreIssues(tx, ctx, o, id)),
        ];
        if (issues.length) throw new ValidationError(issues);
        await guard(o.table, object, () =>
          tx.query(sql`UPDATE ${ref(o.table)} SET deleted_at = NULL, version = version + 1,
              updated_at = now(), updated_by = ${ctx.userId ?? null} WHERE id = ${id}`),
        );
        const doc = (await read(tx, ctx, object, id))!;
        // It comes back like a new one: the room may be taken by now.
        await askOthers(tx, ctx, o.def, doc, undefined, clock());
        await recounts(tx, ctx, object, undefined, doc);
        await audit(tx, ctx, object, id, 'restore', doc, doc);
        await runHooks(tx, ctx, object, 'after_restore', structuredClone(doc));
        return shownTo(ctx, o.def)(doc);
      });
    },

    async history(ctx, object, id, opts = {}) {
      const o = info(object);
      const scope = rowScope(ctx, o, may(ctx, o.def, 'read'));
      checkId(object, id);
      const [row] = await db.query(
        sql`SELECT * FROM ${ref(o.table)} WHERE id = ${id} AND tenant_id = ${ctx.tenantId}${scope}`,
      );
      if (!row) throw new DataError(object, 'DA003', `record ${id} not found`);
      const q = { tenantId: ctx.tenantId, app, object, recordId: id };
      const named = async (list: AuditEntry[]): Promise<AuditEntry[]> => {
        const names = await oldNames(db, app, o.def, list);
        return list.map((e, i) => (names[i] ? { ...e, names: names[i] } : e));
      };
      const all = await readAudit(db, opts.limit === undefined ? q : { ...q, limit: opts.limit });
      if (await seesHistory(db, o.def, ctx, row)) {
        const hidden = hiddenFields(o.def, ctx.roles);
        if (!hidden.length) return named(all);
        const shown = shownTo(ctx, o.def);
        // A change of hidden fields only is not shown at all.
        return named(
          all
            .map((e) => ({ ...e, changes: shown(e.changes) }))
            .filter(
              (e, i) => Object.keys(e.changes).length || !Object.keys(all[i]!.changes).length,
            ),
        );
      }
      return named(all.filter((e) => e.action !== 'update').map((e) => ({ ...e, changes: {} })));
    },

    async readable(ctx, object, ids) {
      const o = info(object);
      const a = readOf(ctx, o.def);
      const real = ids.filter(isUuid);
      if (a === 'none' || !real.length) return new Set();
      const rows = await db.query<{ id: string }>(
        sql`SELECT id FROM ${ref(o.table)} WHERE tenant_id = ${ctx.tenantId} AND deleted_at IS NULL
          AND id = ANY(${real}::uuid[])${rowScope(ctx, o, a)}`,
      );
      return new Set(rows.map((r) => r.id));
    },

    async lines(ctx, object, field, ids) {
      const o = info(object);
      const table = o.children.get(field);
      if (!table || hiddenFields(o.def, ctx.roles).includes(field))
        throw new DataError(`${object}.${field}`, 'DA005', `'${field}' is not a table field`);
      const out = new Map<string, Row[]>();
      const own = await service.readable(ctx, object, ids);
      if (!own.size) return out;
      for (const r of await db.query(
        sql`SELECT * FROM ${ref(table)} WHERE parent_id = ANY(${[...own]}::uuid[])
          ORDER BY parent_id, idx`,
      )) {
        const of = r['parent_id'] as string;
        const rows = out.get(of);
        if (rows) rows.push(visible(r));
        else out.set(of, [visible(r)]);
      }
      return out;
    },

    async changeable(ctx, object, id, field) {
      const o = info(object);
      const scope = rowScope(ctx, o, may(ctx, o.def, 'update'));
      checkId(object, id);
      const f = o.def.fields.find((x) => x.name === field);
      const target = `${object}.${field}`;
      if (!f || !mayReadField(f, ctx.roles))
        throw new DataError(target, 'DA002', `unknown field '${field}'`);
      if (f.readonly || !mayWriteField(f, ctx.roles))
        throw new DataError(target, 'PE001', `'${field}' cannot be set by you`);
      const doc = await read(db, ctx, object, id, scope);
      if (!doc) throw new DataError(object, 'DA003', `record ${id} not found`);
      if (isReplaced(doc)) throw await replacedError(db, ctx, o, doc['replaced_by']);
      refuseLocked(ctx, o, doc);
    },

    async numbers(tenantId, object, field, ids) {
      const rows = await db.query<{ id: string; n: string | number }>(
        sql`SELECT id, ${ident(field)} AS n FROM ${ref(info(object).table)}
          WHERE tenant_id = ${tenantId} AND deleted_at IS NULL AND ${ident(field)} IS NOT NULL
          AND id = ANY(${ids.filter(isUuid)}::uuid[])`,
      );
      return new Map(rows.map((r) => [r.id, Number(r.n)]));
    },

    async list(ctx, object, query = {}) {
      const o = info(object);
      const scope = rowCondition(o.def, o.table, may(ctx, o.def, 'read'), { userId: ctx.userId });
      const def = seenBy(ctx, o.def);
      const queryable = queryableFields(def);
      const where = [
        sql`tenant_id = ${ctx.tenantId}`,
        query.deleted ? sql`deleted_at IS NOT NULL` : sql`deleted_at IS NULL`,
      ];
      if (scope) where.push(scope);
      if (query.deleted) {
        const mine = rowCondition(o.def, o.table, may(ctx, o.def, 'delete'), {
          userId: ctx.userId,
        });
        if (mine) where.push(mine);
      }
      if (query.assignedToMe) where.push(assignedTo(ctx, object, sql`id`));
      const conds: Condition[] = [
        ...Object.entries(query.filter ?? {}).map(([field, v]): Condition =>
          v === null ? { field, op: 'null', value: true } : { field, op: 'eq', value: v },
        ),
        ...(query.where ?? []).map((c) => (c.op === 'search' ? searchable(def, c) : c)),
      ];
      for (const c of conds) {
        if (c.op === 'search') {
          where.push(c.fields.length ? condition(c, 'text') : sql`false`);
          continue;
        }
        const far = overLink(ctx, def, c);
        if (far) {
          where.push(far);
          continue;
        }
        if (!queryable.has(c.field))
          throw new DataError(`${object}.${c.field}`, 'DA005', `cannot filter on '${c.field}'`);
        where.push(
          condition(
            c,
            o.table.columns.find((x) => x.name === c.field)?.type ?? 'text',
            undefined,
            undefined,
            {
              tenantId: ctx.tenantId,
              app,
              object,
              seen: c.op === 'was' ? historyOf(ctx, o) : undefined,
            },
          ),
        );
      }
      // A copy: a fragment is read when the query runs.
      const shownWhere = [...where];
      let loops: string[] = [];
      const inLoop = () => sql`id = ANY(${loops}::uuid[])`;
      /** The record above is one of those shown. */
      let underShown = sql`false`;
      if (query.tree) {
        const { field, under } = query.tree;
        if (!def.fields.some((f) => f.name === field && f.tree))
          throw new DataError(
            `${object}.${field}`,
            'DA005',
            `'${field}' is not the parent of a tree view`,
          );
        if (under !== undefined) checkId(object, under);
        const up = sql`${ref(o.table)}.${ident(field)}`;
        // Inside, the plain column names of the conditions are those of the record above.
        underShown = sql`EXISTS (SELECT 1 FROM ${ref(o.table)} above
          WHERE above.id = ${up} AND ${join(shownWhere, ' AND ')})`;
        loops = await loopsOf(ctx, o, field);
        // Records in a loop stand side by side at the top, and under none.
        if (under === undefined)
          where.push(
            loops.length ? sql`(NOT ${underShown} OR ${inLoop()})` : sql`NOT ${underShown}`,
          );
        else {
          where.push(sql`${ident(field)} = ${under}`);
          if (loops.length) where.push(sql`NOT ${inLoop()}`);
        }
      }
      const sorts = query.sort
        ? [query.sort].flat()
        : [{ field: query.deleted ? 'updated_at' : 'created_at', dir: 'desc' as const }];
      const order: Sql[] = [];
      const search = conds.find((c) => c.op === 'search');
      if (search?.fields.length && !query.sort) order.push(searchRank(search));
      for (const k of sorts) {
        if (!queryable.has(k.field)) {
          throw new DataError(`${object}.${k.field}`, 'DA005', `cannot sort on '${k.field}'`);
        }
        const dir = unsafeRaw(k.dir === 'desc' ? 'DESC' : 'ASC');
        const f = def.fields.find((x) => x.name === k.field);
        const by = optionRank(f, sql`${ident(k.field)}`);
        // Never empty; without NULLS LAST the `newest` index gives the order (physical.ts).
        order.push(k.field === 'created_at' ? sql`${by} ${dir}` : sql`${by} ${dir} NULLS LAST`);
      }
      const last = sorts[sorts.length - 1]?.dir === 'desc' ? 'DESC' : 'ASC';
      order.push(sql`id ${unsafeRaw(last)}`);
      const limit = Math.min(
        Math.max(1, Math.trunc(query.limit ?? LIST_LIMIT.default)),
        LIST_LIMIT.max,
      );
      const offset = Math.max(0, Math.trunc(query.offset ?? 0));
      // Page and count run as two queries in parallel: a count window over the page
      // query forces a full scan and sort before LIMIT applies (faz-9/07).
      const page = query.group
        ? groupedList(ctx, o, def, query.group, where, order)
        : sql`SELECT * FROM ${ref(o.table)}
            WHERE ${join(where, ' AND ')}
            ORDER BY ${join(order)}`;
      const [rows, counted] = await guard(o.table, object, () =>
        Promise.all([
          db.query(sql`${page} LIMIT ${limit} OFFSET ${offset}`),
          db.query(
            sql`SELECT count(*)::int8 AS n FROM ${ref(o.table)} WHERE ${join(where, ' AND ')}`,
          ),
        ]),
      );
      const total = Number(counted[0]?.['n'] ?? 0);
      const shown = shownTo(ctx, o.def);
      // A delete is the last write of a deleted record: who changed it last deleted it.
      const when = (r: Row): Row =>
        query.deleted ? { deleted_at: r['deleted_at'], deleted_by: r['updated_by'] } : {};
      const groups: ListGroup[] = [];
      if (query.group)
        for (const r of rows) {
          const key = (r['sd_key'] as string | null) ?? null;
          const last = groups.at(-1);
          if (last?.key === key) last.rows++;
          else groups.push({ key, count: Number(r['sd_of']), at: Number(r['sd_at']), rows: 1 });
        }
      const out: ListResult = {
        rows: rows.map((r) => shown({ ...visible(r, GROUP_COLUMNS), ...when(r) } as Doc)),
        total,
        ...(query.group ? { groups } : {}),
      };
      if (query.totals?.length && !query.deleted && !query.tree)
        try {
          await addTotals(service, ctx, object, query, out);
        } catch (e) {
          if (!(e instanceof DataError) || e.code !== 'DA016') throw e;
          const { target, code, detail: message, hint } = e;
          delete out.totals;
          out.totals_problem = { target, code, message, hint };
        }
      if (!query.tree) return out;
      const up = ident(query.tree.field);
      const below = await db.query<{ id: string; n: number }>(
        sql`SELECT ${up} AS id, count(*)::int AS n FROM ${ref(o.table)}
          WHERE ${join(
            [
              ...shownWhere,
              sql`${up} = ANY(${rows.map((r) => r['id'])}::uuid[])`,
              ...(loops.length ? [sql`NOT ${inLoop()}`] : []),
            ],
            ' AND ',
          )}
          GROUP BY 1`,
      );
      const children = Object.fromEntries(below.map((r) => [r.id, r.n]));
      if (!loops.length || query.tree.under !== undefined) return { ...out, children };
      // Only where the reader sees the record above too: no word about hidden ones.
      const marked = await db.query<{ id: string }>(
        sql`SELECT id FROM ${ref(o.table)}
          WHERE ${join([...shownWhere, underShown, inLoop(), sql`id = ANY(${rows.map((r) => r['id'])}::uuid[])`], ' AND ')}`,
      );
      return { ...out, children, loops: marked.map((r) => r.id) };
    },

    async aggregate(ctx, object, query) {
      const o = info(object);
      const readable = may(ctx, o.def, 'read');
      const def = seenBy(ctx, o.def);
      const queryable = queryableFields(def);
      const groups: AggregateGroup[] =
        query.groups ?? [query.group, query.group && query.stack].flatMap((g) => g ?? []);
      // `lines.item` / `sum:lines.quantity`: the rows of that child table, joined to their
      // parent, which keeps the tenant, delete and own-record rules (faz-10/01).
      const sided =
        groups.find((g) => g.sides) ??
        (query.sides ? { field: '', sides: query.sides } : undefined);
      const named = [
        ...(query.sides ?? []).map((x) => x.field),
        ...groups.flatMap((g) => (g.sides ? g.sides.map((x) => x.field) : [g.field])),
        ...query.measures.flatMap((m) => [
          ...(m.fn === 'count' || m.fn === 'share' ? [] : [m.field]),
          ...[
            ...(m.where ?? []),
            ...(m.minus ?? []),
            ...(m.fn === 'share' ? (m.of ?? []) : []),
          ].map((c) => c.field),
        ]),
        ...(query.where ?? []).map((c) => c.field),
      ];
      const far = farOf(
        ctx,
        def,
        groups.flatMap((g) => (g.sides ? [] : [g.field])),
        modelFor(model, ctx.roles).objects,
      );
      const isLink = (f: string) =>
        def.fields.some((x) => x.type === 'link' && f.startsWith(`${x.name}.`));
      const asked = new Set((query.where ?? []).map((c) => c.field).filter(isLink));
      const dotted = named.filter((f) => f.includes('.') && !far.fields.has(f) && !asked.has(f));
      const childName = dotted[0]?.split('.')[0];
      const childDef = childName
        ? def.fields.find((f) => f.name === childName && f.type === 'table')
        : undefined;
      if (childName && !childDef)
        throw new DataError(
          `${object}.${childName}`,
          'DA005',
          `'${childName}' is not a table field`,
        );
      for (const f of dotted)
        if (f.split('.')[0] !== childName)
          throw new DataError(`${object}.${f}`, 'DA005', 'a report reads one child table');
      const childTable = childName ? o.children.get(childName)! : undefined;
      const childFields = childDef
        ? queryableFields({ ...o.def, fields: childDef.fields ?? [] })
        : undefined;
      const fieldDef = (f: string) =>
        f.includes('.')
          ? childDef?.fields?.find((x) => x.name === f.split('.')[1])
          : o.def.fields.find((x) => x.name === f);
      const convert = query.measures.some(
        (m) => m.fn !== 'count' && m.fn !== 'share' && fieldDef(m.field)?.currency_field,
      );
      // The lookup of a rate has columns of the same names: the record's need theirs in front.
      const P = childTable || convert || far.joins.length ? 'sd_p' : undefined;
      /** Column of a field: `lines.x` in the child row, others in the parent. */
      const col = (f: string): Sql =>
        f.includes('.')
          ? sql`${ident('sd_c', f.split('.')[1]!)}`
          : sql`${P ? ident(P, f) : ident(f)}`;
      const known = (f: string) =>
        f.includes('.') ? (childFields?.has(f.split('.')[1]!) ?? false) : queryable.has(f);
      const colType = (f: string) => {
        const t = f.includes('.') ? childTable! : o.table;
        const name = f.includes('.') ? f.split('.')[1] : f;
        return t.columns.find((x) => x.name === name)?.type ?? 'text';
      };
      const where = [sql`${col('tenant_id')} = ${ctx.tenantId}`, sql`${col('deleted_at')} IS NULL`];
      const scope = rowCondition(o.def, o.table, readable, { userId: ctx.userId }, col);
      if (scope) where.push(scope);
      // Only the record that counts, unless the question is about the others (D-250).
      if (amends(o) && !named.includes('replaced_by'))
        where.push(sql`${col('replaced_by')} IS NULL`);
      if (query.assignedToMe) where.push(assignedTo(ctx, object, col('id')));
      const seen = historyOf(ctx, o, col);
      const history = { tenantId: ctx.tenantId, app, object, seen };
      for (const c of query.where ?? []) {
        if (c.op === 'search') {
          const own = searchable(def, c);
          where.push(own.fields.length ? condition(own, 'text', undefined, col) : sql`false`);
          continue;
        }
        const away = overLink(ctx, def, c, col);
        if (away) {
          where.push(away);
          continue;
        }
        if (!known(c.field))
          throw new DataError(`${object}.${c.field}`, 'DA005', `cannot filter on '${c.field}'`);
        where.push(condition(c, colType(c.field), col(c.field), col, history));
      }
      const rate = convert ? rateOf(ctx, o, col) : undefined;
      /** An amount in the app's currency (D-248), rounded to cents as a person would. */
      const amount = (f: string): Sql =>
        rate && fieldDef(f)?.currency_field
          ? sql`CASE WHEN ${rate.foreign} THEN round(${col(f)} * ${rate.rate}, 2) ELSE ${col(f)} END`
          : col(f);
      const conds = (list: readonly Condition[]): Sql =>
        join(
          list.map((c) => {
            if (!known(c.field))
              throw new DataError(`${object}.${c.field}`, 'DA005', `cannot filter on '${c.field}'`);
            return condition(c, colType(c.field), col(c.field), col, history);
          }),
          ' AND ',
        );
      if (sided && (sided.by || groups.filter((g) => g.sides).length > 1))
        throw new DataError(object, 'DA005', 'one group over sides, without a date unit');
      const values = query.measures.map((m, i) => {
        if (m.fn === 'share') {
          if (sided) throw new DataError(object, 'DA005', 'share does not add up over sides');
          const of = m.of?.length ? sql` FILTER (WHERE ${conds(m.of)})` : sql``;
          const hit = conds([...m.where, ...(m.of ?? [])]);
          return sql`round(100.0 * count(*) FILTER (WHERE ${hit}) / nullif(count(*)${of}, 0), 1)::text AS ${ident(`v${i}`)}`;
        }
        const filter = m.where?.length ? sql` FILTER (WHERE ${conds(m.where)})` : sql``;
        // Signed values (faz-10/02): `minus` rows and `-` sides count negative.
        const signed = (x: Sql): Sql => {
          const s = sided && m.fn !== 'count' ? sql`${x} * sd_s.sign` : x;
          return m.minus?.length ? sql`CASE WHEN ${conds(m.minus)} THEN -(${s}) ELSE ${s} END` : s;
        };
        if (m.fn === 'count')
          return m.minus?.length
            ? sql`coalesce(sum(${signed(sql`1`)})${filter}, 0)::int8 AS ${ident(`v${i}`)}`
            : sql`count(*)${filter}::int8 AS ${ident(`v${i}`)}`;
        if (!known(m.field))
          throw new DataError(`${object}.${m.field}`, 'DA005', `cannot aggregate '${m.field}'`);
        if (sided && m.fn !== 'sum')
          throw new DataError(
            `${object}.${m.field}`,
            'DA005',
            `${m.fn} does not add up over sides`,
          );
        if (m.minus?.length && m.fn !== 'sum')
          throw new DataError(`${object}.${m.field}`, 'DA005', `${m.fn} cannot take minus`);
        const fn = unsafeRaw(m.fn);
        const scale = fieldDef(m.field)?.scale;
        const expr =
          m.fn === 'avg' && scale !== undefined
            ? sql`round(avg(${amount(m.field)})${filter}, ${scale})`
            : sql`${fn}(${signed(amount(m.field))})${filter}`;
        return sql`(${expr})::text AS ${ident(`v${i}`)}`;
      });
      const keys = groups.map((g) => {
        if (g.sides) {
          for (const x of g.sides)
            if (!known(x.field))
              throw new DataError(`${object}.${x.field}`, 'DA005', `cannot group by '${x.field}'`);
          return sql`sd_s.k::text`;
        }
        const away = far.fields.get(g.field);
        if (!away && !known(g.field))
          throw new DataError(`${object}.${g.field}`, 'DA005', `cannot group by '${g.field}'`);
        return groupKey(
          away?.col ?? col(g.field),
          away?.type ?? colType(g.field),
          g.by,
          o.def.timezone,
        );
      });
      if (query.only && keys[0]) {
        const some = sql`${keys[0]} = ANY(${query.only.filter((k) => k !== null)}::text[])`;
        where.push(query.only.includes(null) ? sql`(${some} OR ${keys[0]} IS NULL)` : some);
      }
      const near = childTable
        ? sql`${ref(childTable)} sd_c JOIN ${ref(o.table)} sd_p ON sd_c.parent_id = sd_p.id`
        : P
          ? sql`${ref(o.table)} sd_p`
          : ref(o.table);
      const base = far.joins.length ? sql`${near} ${join(far.joins, ' ')}` : near;
      // A group over sides: each row once per side with a value (faz-10/02).
      const from = sided?.sides
        ? sql`${base} CROSS JOIN LATERAL (VALUES ${join(
            sided.sides.map((x) => sql`(${col(x.field)}, ${unsafeRaw(String(x.sign))})`),
          )}) AS sd_s(k, sign)`
        : base;
      if (sided) where.push(sql`sd_s.k IS NOT NULL`);
      const keyCols = keys.length
        ? join(keys.map((k, i) => sql`${k} AS ${ident(`sd_k${i}`)}`))
        : sql`NULL::text AS sd_k0`;
      const positions = join(keys.map((_, i) => unsafeRaw(String(i + 1))));
      const order = join(
        keys.map((key, i) => {
          const g = groups[i]!;
          const f = g.sides ? undefined : (far.fields.get(g.field)?.def ?? fieldDef(g.field));
          const place = sql`${unsafeRaw(String(i + 1))} NULLS LAST`;
          return f?.type === 'select' ? sql`${optionRank(f, key)} NULLS LAST, ${place}` : place;
        }),
      );
      if (rate) {
        const used = query.measures.flatMap((m) =>
          m.fn === 'count' || m.fn === 'share' || !fieldDef(m.field)?.currency_field
            ? []
            : [
                m.where?.length
                  ? sql`(${col(m.field)} <> 0 AND ${conds(m.where)})`
                  : sql`${col(m.field)} <> 0`,
              ],
        );
        const [none] = await guard(o.table, object, () =>
          db.query<{ name: string; currency: string; day: string }>(
            sql`SELECT ${col('record_name')} AS name, ${rate.currency} AS currency, (${rate.day})::text AS day
              FROM ${from}
              WHERE ${join([...where, rate.foreign, sql`(${join(used, ' OR ')})`, sql`${rate.rate} IS NULL`], ' AND ')}
              ORDER BY 3, 1 LIMIT 1`,
          ),
        );
        if (none && unseen(ctx, o.def)(o.def.currency!.field))
          throw new DataError(object, 'DA016', 'a rate for a currency is missing');
        if (none)
          throw new DataError(
            `${object}.${o.def.currency!.field}`,
            'DA016',
            `no rate for ${none.currency} on ${none.day} (${none.name}); rates are in ${model.app.rates}`,
            {
              hint: `add a ${model.app.rates} record: ${none.currency}, dated ${none.day} or earlier`,
            },
          );
      }
      if (query.points) {
        const xy = query.measures.flatMap((m) => ('field' in m ? [m.field] : []));
        const named = def.fields.find((f) => f.name === def.title_field && f.type === 'text');
        const title = named
          ? sql`coalesce(nullif(${col(named.name)}, ''), ${col('record_name')})`
          : col('record_name');
        const rows = await guard(o.table, object, () =>
          db.query<{ id: string; title: string; x: string; y: string }>(sql`SELECT
              ${col('id')}::text AS id, ${title} AS title,
              (${amount(xy[0]!)})::text AS x, (${amount(xy[1]!)})::text AS y
            FROM ${from}
            WHERE ${join([...where, ...xy.map((f) => sql`${col(f)} IS NOT NULL`)], ' AND ')}
            ORDER BY ${col('created_at')} DESC, ${col('id')} DESC LIMIT ${POINTS + 1}`),
        );
        return rows.map((r) => ({ key: r.id, title: r.title, values: [r.x, r.y] }));
      }
      if (query.reached) {
        const f = query.reached;
        // How far each record got along the steps, and whether it can still go on.
        const place = sql`array_position(${query.steps ?? []}::text[], s.state)`;
        const furthest = query.steps
          ? sql`, f AS (SELECT max(${place}) AS at,
              bool_or(r.state = ANY(${o.def.workflow!.final}::text[])) AS ended
              FROM s JOIN r USING (id) GROUP BY id)`
          : sql``;
        const stayed = query.steps
          ? sql`, (SELECT count(*) FROM f WHERE NOT ended AND at = ${place}) AS open,
              (SELECT count(*) FROM f WHERE ended AND at = ${place}) AS ended`
          : sql``;
        // The state a record is in counts too: a record may be older than its history. Each line
        // of the history names the state before and the one after.
        const rows = await guard(o.table, object, () =>
          db.query<{ state: string; n: string; open?: string; ended?: string }>(sql`WITH r AS (
              SELECT ${col('id')} AS id, ${col(f)}::text AS state,
                ${seen ? sql`(${seen})` : sql`true`} AS seen FROM ${from}
              WHERE ${join(where, ' AND ')}),
            s AS (SELECT id, state FROM r UNION
              SELECT r.id, was.state FROM r JOIN sd_core.audit a ON a.record_id = r.id AND r.seen
              CROSS JOIN LATERAL (VALUES (a.changes -> ${f} ->> 0), (a.changes -> ${f} ->> 1)) AS was(state)
              WHERE a.tenant_id = ${ctx.tenantId} AND a.app = ${app} AND a.object = ${object}
                AND a.changes -> ${f} IS NOT NULL)
            ${furthest}
            SELECT state, count(*) AS n${stayed} FROM s WHERE state IS NOT NULL GROUP BY 1 ORDER BY 1`),
        );
        return rows.map((r) => ({
          key: r.state,
          values: [r.n, ...(query.steps ? [r.open ?? 0, r.ended ?? 0] : [])].map(Number),
        }));
      }
      if (query.stack || query.top) {
        const vs = query.measures.map((_, i) => ident(`v${i}`));
        const v0 = sql`${vs[0]!}::numeric`;
        const adds = query.measures.every((m) => m.fn === 'count' || m.fn === 'sum');
        const top = query.top;
        // Every part and group ranked by all it holds; the small ones become one. Without `top` the
        // groups stand in their own order and the largest keys drop out, as below.
        const rows = await guard(o.table, object, () =>
          db.query(sql`WITH g AS (SELECT ${keyCols}${query.stack ? sql`` : sql`, NULL::text AS sd_k1`}, ${join(values)}
              FROM ${from} WHERE ${join(where, ' AND ')} GROUP BY ${positions}),
            t AS (SELECT *, coalesce(sum(${v0}) OVER (PARTITION BY sd_k1), 0) AS sd_t,
              sum(${v0}) OVER (PARTITION BY sd_k0) AS sd_u FROM g),
            n AS (SELECT *, dense_rank() OVER (ORDER BY sd_t DESC, sd_k1 NULLS LAST) AS sd_n,
              dense_rank() OVER (ORDER BY ${top ? sql`sd_u DESC NULLS LAST, ` : sql``}sd_k0 NULLS LAST) AS sd_d FROM t),
            p AS (SELECT *, sd_n >= ${STACK_PARTS} AND max(sd_n) OVER () > ${STACK_PARTS} AS sd_rest,
              ${top ? sql`sd_d > ${top}` : sql`false`} AS sd_others FROM n)
          SELECT CASE WHEN sd_others THEN NULL ELSE sd_k0 END AS sd_k0, sd_others,
            CASE WHEN sd_rest THEN NULL ELSE sd_k1 END AS sd_k1, sd_rest,
            ${join(vs.map((v) => sql`sum(${v}::numeric)::text AS ${v}`))}
          FROM p WHERE ${top && adds ? sql`true` : sql`sd_d <= ${top ?? query.limit ?? AGGREGATE_GROUPS}`}
          GROUP BY 1, 2, 3, 4
          ORDER BY 2, ${top ? sql`min(sd_d)` : sql`1 NULLS LAST`}, min(sd_n)`),
        );
        return rows.map((r) => ({
          key: r['sd_k0'] as string | null,
          ...(r['sd_others'] ? { others: true as const } : {}),
          ...(query.stack ? { stack: r['sd_k1'] as string | null } : {}),
          ...(query.stack && r['sd_rest'] ? { rest: true as const } : {}),
          values: query.measures.map((m, i) => {
            const v = r[`v${i}`] as string | null;
            return m.fn === 'count' ? Number(v) : v;
          }),
        }));
      }
      const rows = await guard(o.table, object, () =>
        db.query(sql`SELECT ${keyCols}, ${join(values)} FROM ${from}
          WHERE ${join(where, ' AND ')}
          ${keys.length ? sql`GROUP BY ${positions} ORDER BY ${order} LIMIT ${query.limit ?? AGGREGATE_GROUPS}` : sql``}`),
      );
      return rows.map((r) => ({
        key: (r['sd_k0'] as string | null) ?? null,
        ...(query.groups
          ? { keys: query.groups.map((_, i) => (r[`sd_k${i}`] as string | null) ?? null) }
          : {}),
        values: query.measures.map((m, i) => {
          const v = r[`v${i}`];
          if (v === null || v === undefined) return m.fn === 'count' ? 0 : null;
          return m.fn === 'count' ? Number(v) : String(v);
        }),
      }));
    },
  };
  return service;
}

/** Adds the sums of a list to its page: the same sums as those of a report over these records. */
async function addTotals(
  service: Pick<RecordService, 'aggregate'>,
  ctx: Ctx,
  object: string,
  query: ListQuery,
  out: ListResult,
): Promise<void> {
  const fields = query.totals!;
  const ask = {
    where: [
      ...Object.entries(query.filter ?? {}).map(([field, v]): Condition =>
        v === null ? { field, op: 'null', value: true } : { field, op: 'eq', value: v },
      ),
      ...(query.where ?? []),
    ],
    ...(query.assignedToMe ? { assignedToMe: true } : {}),
    measures: fields.map((field) => ({ fn: 'sum' as const, field })),
  };
  const named = (values: readonly (string | number | null)[] = []): Totals =>
    Object.fromEntries(fields.map((f, i) => [f, (values[i] as string | null | undefined) ?? null]));
  // One after the other: a list shall not take more connections because it has a foot.
  const [all] = await service.aggregate(ctx, object, ask);
  out.totals = named(all?.values);
  if (!query.group || !out.groups?.length) return;
  const { field, by } = query.group;
  const sums = await service.aggregate(ctx, object, {
    ...ask,
    group: by ? { field, by } : { field },
    only: out.groups.map((g) => g.key),
    limit: out.groups.length,
  });
  const of = new Map(sums.map((r) => [r.key, r.values]));
  for (const g of out.groups) g.totals = named(of.get(g.key));
}

/** What a list in groups adds to its rows. */
const GROUP_COLUMNS = ['sd_n', 'sd_key', 'sd_rank', 'sd_at', 'sd_of'];

/**
 * What a select sorts by (D-214): the place of its value among the options as written, so that
 * low, normal, high is that order. A value that is none of them has no place: it comes last.
 */
function optionRank(f: Field | undefined, col: Sql): Sql {
  if (f?.type !== 'select' || !f.options) return col;
  return sql`array_position(${f.options.map((o) => o.value)}::text[], ${col}::text)`;
}

/** Ranks rows by the first search field: starts with the words, contains them, other. */
function searchRank(c: Condition & { op: 'search' }): Sql {
  const first = ident(c.fields[0]!);
  const text = c.value.map(escapeLike).join(' ');
  return sql`CASE WHEN ${first}::text ILIKE ${`${text}%`} THEN 0 WHEN ${first}::text ILIKE ${`%${text}%`} THEN 1 ELSE 2 END`;
}

/** A list (files, options) goes to its JSON column as JSON: the driver would write `{a,b}`. */
const stored = (v: unknown): unknown => (Array.isArray(v) ? JSON.stringify(v) : v);

function visible(row: Row, extra: readonly string[] = []): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) if (!HIDDEN.has(k) && !extra.includes(k)) out[k] = v;
  return out;
}

/** Explains why an update/remove matched no row: stale version or missing record. */
async function missingOrConflict(
  db: Db,
  ctx: Ctx,
  table: Sql,
  object: string,
  id: string,
  version: number | undefined,
  scope: Sql,
): Promise<never> {
  const [cur] = await db.query<{ version: number }>(
    sql`SELECT version FROM ${table} WHERE id = ${id} AND tenant_id = ${ctx.tenantId} AND deleted_at IS NULL${scope}`,
  );
  if (cur && version !== undefined && cur.version !== version) {
    throw new DataError(
      object,
      'DA004',
      `record ${id} is at version ${cur.version}, not ${version}`,
    );
  }
  throw new DataError(object, 'DA003', `record ${id} not found`);
}

const unseen =
  (ctx: Ctx, def: ObjectDef) =>
  (field: string): boolean =>
    def.fields.some((f) => f.name === field && !mayReadField(f, ctx.roles));

/** Runs a statement and turns PostgreSQL constraint errors into DataErrors. */
async function guard<T>(
  t: Table,
  target: string,
  fn: () => Promise<T>,
  /** A field the caller cannot read: what its values are is not said by its name. */
  hidden: (field: string) => boolean = () => false,
): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const err = e as { code?: string; column?: string; constraint?: string; message?: string };
    const byConstraint = (suffix: string): string | undefined =>
      t.columns.find((c) =>
        suffix === 'fk' ? c.references?.name === err.constraint : c.check?.name === err.constraint,
      )?.name ??
      t.indexes
        .find((i) => i.name === err.constraint)
        ?.columns.filter((c) => c !== 'tenant_id')
        .join(',');
    const at = (field: string | undefined): string => (field ? `${target}.${field}` : target);
    switch (err.code) {
      case '23502':
        throw new DataError(at(err.column), 'DA011', `'${err.column ?? '?'}' is required`);
      case '23503': {
        const f = byConstraint('fk');
        throw new DataError(at(f), 'DA012', `linked record for '${f ?? '?'}' not found`);
      }
      case '23514': {
        const f = byConstraint('chk');
        throw new DataError(
          at(f),
          'DA013',
          `value of '${f ?? '?'}' breaks rule ${err.constraint ?? ''}`.trim(),
        );
      }
      case '23505': {
        const f = byConstraint('uq');
        const group = f?.split(',') ?? [];
        if (group.some(hidden))
          throw new DataError(target, 'DA014', 'a value or values together are already used');
        // It stands at the first field; the words name them all.
        if (group.length > 1)
          throw new DataError(
            at(group[0]),
            'DA014',
            `values of '${group.join(', ')}' are already used together`,
          );
        throw new DataError(at(f), 'DA014', `value of '${f ?? '?'}' is already used`);
      }
      case '22P02':
      case '22003':
      case '22007':
      case '22008':
        throw new DataError(target, 'DA015', (err.message ?? '').split('\n')[0]!);
      case '40P01': // two saves that wait for each other; PostgreSQL ended this one
        throw new DataError(target, 'DA004', 'saved by someone else at the same moment; try again');
      case '54000': // a text longer than an index entry can be
        throw new DataError(target, 'DA013', 'a text is too long for an indexed field');
      default:
        throw e;
    }
  }
}
