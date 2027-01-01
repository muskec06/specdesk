// SPDX-License-Identifier: AGPL-3.0-or-later
/** What every part of the record service stands on: the tables of the spec, rights, reading one record, rows of tables, the audit entry. */
import {
  bareDoc,
  deniedIn,
  hiddenColumns,
  hiddenFields,
  mayReadField,
  mayWriteField,
  modelFor,
  type Field,
  type ObjectDef,
  type Operation,
  type SpecModel,
} from '@specdesk/spec';
import { ident, join, sql, type Sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';
import { publishLive, rowOf } from '../live/live.js';
import { createNotifier } from '../notify/notify.js';
import { queueWebhooks } from '../notify/webhook.js';
import { toPhysical, type PhysicalSchema, type Table } from '../schema/physical.js';
import { COPY_OF, diffRecords, writeAudit, type AuditAction } from './audit.js';
import { rowCondition } from './conditions.js';
import { DataError } from './errors.js';
import { access, checkLimits, demand, withinLimits, type Access } from './permissions.js';
import type { Ctx, Doc, Input, OpenRecords, ServiceOptions } from './record-types.js';
import { isUuid, uuidv7 } from './uuid.js';
import type { FieldIssue } from './validate.js';

export const HIDDEN = new Set(['tenant_id', 'deleted_at', 'parent_id']);

const physicals = new WeakMap<SpecModel, PhysicalSchema>();

/** The physical schema of a model, built once (hooks create services per write). */
export function physicalOf(model: SpecModel): PhysicalSchema {
  let p = physicals.get(model);
  if (!p) physicals.set(model, (p = toPhysical(model)));
  return p;
}

export interface ObjectInfo {
  def: ObjectDef;
  table: Table;
  /** Writable scalar fields of the parent table. */
  fields: Set<string>;
  /** Table field name → child table. */
  children: Map<string, Table>;
}

/** A list (files, options) goes to its JSON column as JSON: the driver would write `{a,b}`. */
export const stored = (v: unknown): unknown => (Array.isArray(v) ? JSON.stringify(v) : v);

export function visible(row: Row, extra: readonly string[] = []): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) if (!HIDDEN.has(k) && !extra.includes(k)) out[k] = v;
  return out;
}

/** A column nobody gives a value for. */
const setByApp = (c: Field): boolean => c.readonly || c.computed !== undefined;
/** One that code gave a value: nobody sends it along, and it would be lost. */
const setByCode = (c: Field): boolean =>
  c.readonly && [c.computed, c.fetch, c.rollup, c.worked].every((x) => x === undefined);

const plain = (v: unknown): string =>
  v === null || v === undefined || v === '' ? '' : v instanceof Date ? v.toISOString() : String(v);
/** Whether a caller's value of a column is the stored one, however it is written. */
export const alike = (c: Field, a: unknown, b: unknown): boolean =>
  plain(a) === plain(b) ||
  (c.type === 'date' && plain(a).slice(0, 10) === plain(b).slice(0, 10)) ||
  (c.type === 'datetime' && Date.parse(plain(a)) === Date.parse(plain(b))) ||
  (/^(int|decimal|money)$/.test(c.type) &&
    plain(a) !== '' &&
    plain(b) !== '' &&
    Number(a) === Number(b)) ||
  (Array.isArray(a) &&
    Array.isArray(b) &&
    JSON.stringify([...(a as unknown[])].sort()) === JSON.stringify([...(b as unknown[])].sort()));
/** A stored value as a caller writes it. */
const written = (c: Field, v: unknown): unknown => {
  const iso = v instanceof Date ? v.toISOString() : undefined;
  return iso === undefined ? (v ?? null) : c.type === 'date' ? iso.slice(0, 10) : iso;
};
/** The id a row was sent with; none when it is empty. */
export const rowId = (r: Row): string | undefined =>
  typeof r['id'] === 'string' && r['id'] !== '' ? r['id'].toLowerCase() : undefined;
/** A copy through a link that now leads elsewhere is fetched again, not taken along. */
const followed = (c: Field, fields: readonly Field[], was: Row, now: Row): boolean => {
  const link = c.fetch?.split('.')[0];
  const f = link === undefined ? undefined : fields.find((x) => x.name === link);
  return f !== undefined && !alike(f, was[f.name], now[f.name]);
};

/**
 * The values of a proposal with the columns for some roles that its rows do not mention as the
 * record has them: the proposer may not have seen those, and who decides sees only what is listed
 * (faz-44/03). Any other column is as in a write: one that is left out is empty.
 */
export function withLeftOut(def: ObjectDef, values: Input, doc: Doc): Input {
  const out: Input = { ...values };
  for (const f of def.fields) {
    const given = values[f.name];
    if (!f.fields || !Array.isArray(given) || !Array.isArray(doc[f.name])) continue;
    const left = [...(doc[f.name] as Row[])];
    const take = (fits: (x: Row) => boolean) => {
      const i = left.findIndex(fits);
      return i < 0 ? undefined : left.splice(i, 1)[0];
    };
    const rows = (given as unknown[]).map((r) =>
      typeof r === 'object' && r !== null ? (r as Row) : {},
    );
    const own = rows.map((r) =>
      rowId(r) === undefined ? undefined : take((x) => x['id'] === rowId(r)),
    );
    out[f.name] = rows.map((r, i) => {
      const some = f.fields!.filter((c) => (c.read ?? c.write) !== undefined && !setByApp(c));
      const rest = some.filter((c) => !Object.hasOwn(r, c.name));
      const told = f.fields!.filter((c) => !rest.includes(c) && !setByApp(c));
      const was =
        own[i] ??
        (rowId(r) === undefined && rest.length
          ? take((x) => told.every((c) => alike(c, x[c.name], r[c.name])))
          : undefined);
      if (!was) return r;
      const row: Row = { ...r };
      const now: Row = { ...r };
      for (const c of rest) if (c.fetch === undefined) now[c.name] = was[c.name];
      for (const c of rest)
        if (Object.hasOwn(was, c.name) && !followed(c, f.fields!, was, now))
          row[c.name] = written(c, was[c.name]);
      return row;
    });
  }
  return out;
}

/** What `wholeRows` took from the stored rows, by the target of its issues. */
export type Kept = Map<string, { field: string; row: number; column: string; value: unknown }>;

/**
 * What the caller cannot set is there already and not theirs to mend: no issue and no look at
 * its link, and a value that does not fit any more stays.
 */
export function leaveKept(
  checked: {
    issues: FieldIssue[];
    values: Record<string, unknown>;
    links: { target: string }[];
  },
  kept: Kept,
): void {
  if (!kept.size) return;
  checked.issues = checked.issues.filter(({ target }) => {
    const k = kept.get(target.replace(/(\.\w+)\[\d+\]$/, '$1'));
    if (!k) return true;
    const rows = checked.values[k.field];
    const row = Array.isArray(rows) ? (rows[k.row] as Row | undefined) : undefined;
    if (row) row[k.column] = k.value;
    return false;
  });
  const links = checked.links.filter((l) => !kept.has(l.target));
  checked.links.splice(0, checked.links.length, ...links);
}

export const unseen =
  (ctx: Ctx, def: ObjectDef) =>
  (field: string): boolean =>
    def.fields.some((f) => f.name === field && !mayReadField(f, ctx.roles));

/** Explains why an update/remove matched no row: stale version or missing record. */
export async function missingOrConflict(
  db: Db,
  ctx: Ctx,
  table: Sql,
  object: string,
  id: string,
  version: number | undefined,
  scope: Sql,
  /** Said of a record the caller reads and may not write. */
  outside?: { read: Sql; op: string; rule: readonly string[] },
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
  if (!cur && outside?.rule.length) {
    const [seen] = await db.query(
      sql`SELECT id FROM ${table} WHERE id = ${id} AND tenant_id = ${ctx.tenantId} AND deleted_at IS NULL${outside.read}`,
    );
    if (seen)
      throw new DataError(object, 'PE004', `the record is outside the rows you may ${outside.op}`, {
        hint: `your rule: ${outside.rule.join(' or ')}`,
      });
  }
  throw new DataError(object, 'DA003', `record ${id} not found`);
}

/** Runs a statement and turns PostgreSQL constraint errors into DataErrors. */
export async function guard<T>(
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
          `the value of '${f ?? '?'}' is over a limit or none of its options`,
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

export function createRecordBase(
  db: Db,
  model: SpecModel,
  opts: ServiceOptions,
  createRecordService: OpenRecords,
) {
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
    /** The part of the corrected record this one is a copy of. */
    from?: string,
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
      changes: {
        ...diffRecords(info(object).def, before, after),
        ...(from ? { [COPY_OF]: [null, from] as [unknown, unknown] } : {}),
      },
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
    const inside = hiddenColumns(def, ctx.roles);
    if (!hidden.size && !inside.size) return (doc) => doc;
    const row = (r: unknown, gone: ReadonlySet<string>) =>
      typeof r === 'object' && r !== null && !Array.isArray(r)
        ? Object.fromEntries(Object.entries(r).filter(([k]) => !gone.has(k)))
        : r;
    return (doc) =>
      Object.fromEntries(
        Object.entries(doc).flatMap(([k, v]: [string, unknown]) => {
          if (hidden.has(k)) return [];
          const gone = inside.get(k);
          return [[k, gone && Array.isArray(v) ? v.map((r: unknown) => row(r, gone)) : v]];
        }),
      ) as typeof doc;
  };

  /** Fields the caller may not set: unknown when they cannot read them, else DV009. */
  const fieldIssues = (ctx: Ctx, def: ObjectDef, input: Input): FieldIssue[] => {
    const gone = deniedIn(def, ctx.roles, input);
    if (gone !== undefined)
      throw new DataError(
        `${def.name}.${gone}`,
        'DA002',
        `unknown field '${gone.split('.').at(-1)!}'`,
      );
    return def.fields.flatMap((f): FieldIssue[] => {
      if (!Object.hasOwn(input, f.name) || mayWriteField(f, ctx.roles)) return [];
      const target = `${def.name}.${f.name}`;
      if (f.readonly || f.computed !== undefined) return []; // reported by the validation
      const message = `'${f.name}' can be set by ${(f.write ?? f.read)!.join(', ')} only`;
      return [{ target, code: 'DV009', message }];
    });
  };

  /** Whether the write has rows of a table with columns the caller may not read or not set. */
  const partRows = (ctx: Ctx, def: ObjectDef, input: Input): Field[] =>
    def.fields.filter(
      (f) =>
        Array.isArray(input[f.name]) &&
        f.fields?.some((c) => setByCode(c) || (!mayWriteField(c, ctx.roles) && !setByApp(c))),
    );

  /**
   * The rows of a write with the columns the caller may not set as they are stored (faz-44/03): a
   * row is the one with its id, else one that is the same in all the caller gave. What they gave
   * for such a column counts only when it is what is there.
   */
  function wholeRows(
    ctx: Ctx,
    def: ObjectDef,
    input: Input,
    before: Doc | undefined,
    /** Rows of a new record in place of `before`: what code wrote stays with the old one. */
    fresh = false,
  ): { input: Input; issues: FieldIssue[]; kept: Kept } {
    const out: Input = { ...input };
    const issues: FieldIssue[] = [];
    const kept: Kept = new Map();
    for (const f of partRows(ctx, def, input)) {
      const closed = f.fields!.filter((c) => !mayWriteField(c, ctx.roles) && !setByApp(c));
      const open = f.fields!.filter((c) => !closed.includes(c) && !setByApp(c));
      // Without what a formula gave: that is worked out again.
      const bare = before && (bareDoc(def, before)[f.name] as Row[] | undefined);
      const left = ((before?.[f.name] as Row[] | undefined) ?? []).map((full, i) => ({
        full,
        bare: bare?.[i] ?? full,
      }));
      const take = (fits: (r: Row) => boolean) => {
        const i = left.findIndex((x) => fits(x.full));
        return i < 0 ? undefined : left.splice(i, 1)[0];
      };
      const given = (input[f.name] as unknown[]).map((r) =>
        typeof r === 'object' && r !== null ? (r as Row) : {},
      );
      // Those with an id first: another row may look the same.
      const own = given.map((r) =>
        rowId(r) === undefined ? undefined : take((x) => x['id'] === rowId(r)),
      );
      out[f.name] = given.map((r, i) => {
        const was =
          own[i] ??
          (rowId(r) === undefined
            ? take((x) => open.every((c) => alike(c, x[c.name], r[c.name])))
            : undefined);
        const row: Row = { ...r };
        const keep = (c: Field, from: Row) => {
          const value = written(c, from[c.name]);
          row[c.name] = value;
          const target = `${def.name}.${f.name}[${i}].${c.name}`;
          kept.set(target, { field: f.name, row: i, column: c.name, value });
        };
        // Links first: a copy asks whether its link leads elsewhere now.
        for (const c of [...closed].sort((a, b) => +!!a.fetch - +!!b.fetch)) {
          const target = `${def.name}.${f.name}[${i}].${c.name}`;
          if (Object.hasOwn(r, c.name)) {
            if (!alike(c, was?.full[c.name], r[c.name]))
              issues.push({
                target,
                code: 'DV009',
                message: `'${c.name}' can be set by ${(c.write ?? c.read)!.join(', ')} only`,
              });
            Reflect.deleteProperty(row, c.name);
          }
          if (was && !followed(c, f.fields!, was.full, row)) keep(c, was.bare);
        }
        for (const c of fresh ? [] : f.fields!.filter(setByCode))
          if (was && (!Object.hasOwn(r, c.name) || alike(c, was.full[c.name], r[c.name])))
            keep(c, was.full);
        return row;
      });
    }
    return { input: out, issues, kept };
  }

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

  /** Records of the object may be replaced by corrected ones: it has the columns of D-250. */
  const amends = (o: ObjectInfo): boolean => o.def.workflow?.amend !== undefined;

  /** For parts of records that may be corrected: not a part of one that was replaced. */
  const partOfCurrent = (
    o: ObjectInfo,
    col: (f: string) => Sql = (f) => sql`${ident(f)}`,
  ): { link: string; met: Sql } | undefined => {
    const f = o.def.fields.find((x) => x.revisable);
    if (!f) return undefined;
    const met = sql`(${col(f.name)} IN (SELECT id FROM ${ref(info(f.to!).table)}
      WHERE replaced_by IS NOT NULL)) IS NOT TRUE`;
    return { link: f.name, met };
  };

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

  return {
    db,
    model,
    opts,
    createRecordService,
    setup,
    clock,
    notifier,
    may,
    readOf,
    physical,
    S,
    app,
    audit,
    objects,
    info,
    ref,
    rowScope,
    checkRowRule,
    seenBy,
    shownTo,
    fieldIssues,
    partRows,
    wholeRows,
    checkId,
    split,
    writeChildren,
    amends,
    partOfCurrent,
    read,
  };
}

export type RecordBase = ReturnType<typeof createRecordBase>;
