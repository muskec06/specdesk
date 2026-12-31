// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a changed spec asks of the records that are there (faz-38/06, D-372): those with an option
 * that goes get another one, and those that are empty a value. Done before or after the migration,
 * all organisations at once and all or nothing, with a line in the history of each record.
 */
import { copiesOver, type Field, type SpecModel } from '@specdesk/spec';
import { keptLines, writeAudit, type LineChange } from '../data/audit.js';
import { validateRecord } from '../data/validate.js';
import { ident, join, sql, unsafeRaw, type Identifier, type Sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import {
  admitValues,
  quoteIdent,
  tableRef,
  type Column,
  type PhysicalSchema,
  type Table,
} from '../schema/physical.js';
import { diffSchemas } from './diff.js';
import { moveSaved } from './saved-queries.js';
import { LimitError, recomputeObject, recomputeOrder } from './recompute.js';
import { MIGRATE_LOCK, MigrationError, readSnapshot, storeSnapshot } from './store.js';

/** Records with `from` get `to`; '' stands for those that are empty. */
export interface ValueMove {
  from: string;
  to: string;
  /** Other fields of the same records and their values: a state may become a tick. */
  set?: Record<string, string>;
}

export interface MovedValues extends ValueMove {
  count: number;
  deleted: number;
}

class Rollback extends Error {}
const BATCH = 500;
const FILLS = [
  'text',
  'longtext',
  'select',
  'multiselect',
  'int',
  'decimal',
  'money',
  'bool',
  'date',
  'datetime',
];

const refuse = (target: string, message: string): never => {
  throw new MigrationError([{ target, code: 'MG015', message }]);
};

/** The table and column as they are in the database now; undefined when they are still to come. */
export function placeNow(
  old: PhysicalSchema | undefined,
  next: PhysicalSchema,
  table: string,
  column: string,
): { table: Table; column: Column } | undefined {
  const t = next.tables.find((x) => x.name === table);
  const c = t?.columns.find((x) => x.name === column);
  const was =
    old?.tables.find((x) => x.name === table) ?? old?.tables.find((x) => x.name === t?.renamedFrom);
  const now =
    was?.columns.find((x) => x.name === column) ??
    was?.columns.find((x) => x.name === c?.renamedFrom);
  return was && now ? { table: was, column: now } : undefined;
}

/** Lets `values` into a column whose rule is still the one of the spec before. */
async function admit(
  tx: Db,
  schema: string,
  at: { table: Table; column: Column },
  values: string[],
) {
  const { check } = at.column;
  if (!check) return;
  const T = tableRef(schema, at.table.name);
  // The next migration finds this rule, and puts the one of the spec in its place.
  admitValues(at.column, values);
  const { expr } = at.column.check!;
  await tx.exec(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${quoteIdent(check.name)};`);
  await tx.exec(`ALTER TABLE ${T} ADD CONSTRAINT ${quoteIdent(check.name)} CHECK (${expr});`);
}

const textsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(String) : [String(value)];
/** A value as the column takes it: the options of a multiselect are a list. */
const valueSql = (value: unknown): Sql =>
  Array.isArray(value) ? sql`${JSON.stringify(value)}::jsonb` : sql`${value}`;
/** Whether the column has `from`, a multiselect among others. */
const hasSql = (C: Identifier, field: Field, from: string): Sql =>
  !from
    ? sql`${C} IS NULL`
    : field.type === 'multiselect'
      ? sql`${C} @> ${JSON.stringify([from])}::jsonb`
      : sql`${C} = ${from}`;
/** The value after the move; in a multiselect the others stay, each once and in the order of the options. */
const movedSql = (C: Identifier, field: Field, from: string, value: unknown): Sql =>
  !from || field.type !== 'multiselect'
    ? valueSql(value)
    : sql`(SELECT jsonb_agg(x ORDER BY array_position(${(field.options ?? []).map((o) => o.value)}::text[], x), x)
        FROM (SELECT DISTINCT jsonb_array_elements_text((${C} - ${from}::text) || ${valueSql(value)}) AS x) o)`;

/** What `moves` ask, held against the spec alone; throws MigrationError. */
export function readMoves(model: SpecModel, path: string, moves: readonly ValueMove[]) {
  const [object = '', first = '', second, ...rest] = path.split('.');
  const def = model.objects.find((o) => o.name === object);
  const top = def?.fields.find((f) => f.name === first);
  const field = second === undefined ? top : top?.fields?.find((f) => f.name === second);
  if (!def || !top || !field || rest.length)
    return refuse(path, `no field '${path}' in the spec; name it as <object>.<field>`);
  const child = second !== undefined;
  const values = checked(path, field, moves).map((m) => ({
    ...m,
    also: Object.entries(m.set ?? {}).map(([name, to]) => {
      const f = child ? undefined : def.fields.find((x) => x.name === name);
      if (!f || f === field)
        return refuse(
          path,
          `no other field '${name}' in ${object} to set beside it` +
            (field.options && m.from
              ? `; if it is an option, give it a move of its own: ${path}:${name}=${to}`
              : ''),
        );
      return { field: f, value: checked(`${object}.${name}`, f, [{ from: '', to }])[0]!.value };
    }),
  }));
  return { object, first, field, child, values };
}

/**
 * `path` is `<object>.<field>`, or `<object>.<table>.<field>` for a row of a table. Throws
 * MigrationError and changes nothing when a move cannot be.
 */
export async function moveValues(
  db: Db,
  model: SpecModel,
  next: PhysicalSchema,
  path: string,
  moves: readonly ValueMove[],
  opts: { userId?: string; dryRun?: boolean } = {},
): Promise<MovedValues[]> {
  const { object, first, field, child, values } = readMoves(model, path, moves);
  const tableName = child ? `${object}__${first}` : object;
  const out: MovedValues[] = [];
  const run = async (tx: Db) => {
    await tx.query(sql`SELECT pg_advisory_xact_lock(${MIGRATE_LOCK})`);
    const old = await readSnapshot(tx, next.schema);
    const at = placeNow(old, next, tableName, field.name);
    if (!old || !at) return refuse(path, 'the database does not have it yet: db apply first');
    const column = next.tables
      .find((t) => t.name === tableName)!
      .columns.find((c) => c.name === field.name)!;
    if (at.column.type !== column.type)
      return refuse(path, `it is still ${at.column.type} in the database: db apply first`);
    // Nobody writes an old value while they go. The record before its rows, as a save has it.
    for (const t of [...(child ? [at.table.parent!.table] : []), at.table.name])
      await tx.exec(`LOCK TABLE ${tableRef(next.schema, t)} IN SHARE ROW EXCLUSIVE MODE;`);
    if (field.options) {
      const to = values.flatMap((m) => textsOf(m.value));
      await admit(tx, next.schema, at, to);
    }
    // What is set beside it, as it is in the database now.
    const beside = (f: Field) => {
      const c = placeNow(old, next, tableName, f.name);
      if (
        c?.column.type !==
        next.tables.find((t) => t.name === tableName)!.columns.find((x) => x.name === f.name)!.type
      )
        return refuse(
          `${object}.${f.name}`,
          'the database does not have it yet: db apply --move does both',
        );
      return c;
    };
    for (const m of values)
      for (const a of m.also) {
        const c = beside(a.field);
        if (a.field.options) await admit(tx, next.schema, c, textsOf(a.value));
      }
    out.push(
      ...(await moveAll(
        tx,
        model,
        next.schema,
        { object, table: first, child },
        field,
        at,
        values.map((m) => ({
          ...m,
          beside: m.also.map((a) => ({ ...a, column: beside(a.field).column.name })),
        })),
        opts.userId,
      )),
    );
    if (!child) await moveSaved(tx, model, object, field.name, values);
    // What follows the field in other records says the same as it, without a line of its own.
    if (field.options && !child)
      for (const g of copiesOver(model, object))
        for (const { copy, reads } of g.items) {
          if (reads !== field.name || copy.links.at(-1)!.to !== object || !copy.field.options)
            continue;
          const there = placeNow(old, next, g.def.name, copy.field.name);
          if (there?.column.type !== at.column.type) continue;
          const keeps = new Set(copy.field.options.map((o) => o.value));
          const due = values.filter((m) => m.from && !keeps.has(m.from));
          if (!due.length) continue;
          await admit(
            tx,
            next.schema,
            there,
            due.flatMap((m) => textsOf(m.value)),
          );
          const D = ident(there.column.name);
          for (const m of due)
            await tx.query(sql`UPDATE ${ident(next.schema, there.table.name)}
              SET ${D} = ${movedSql(D, copy.field, m.from, m.value)} WHERE ${hasSql(D, copy.field, m.from)}`);
        }
    if (out.some((m) => m.count)) {
      const plan = diffSchemas(old, next);
      // Formulas and counts are of the new spec: worked out now, or with the migration to it.
      if (plan.ops.length || plan.refused.length)
        old.moved = [...new Set([...(old.moved ?? []), object])];
      else
        for (const o of recomputeOrder(model, [object])) await recomputeObject(tx, model, next, o);
    }
    await storeSnapshot(tx, old);
    if (opts.dryRun) throw new Rollback();
  };
  try {
    await db.transaction(run);
  } catch (e) {
    if (e instanceof Rollback) return out;
    if (e instanceof LimitError)
      throw new MigrationError([{ target: path, code: 'MG012', message: e.message }]);
    if ((e as { code?: string }).code === '23505')
      return refuse(
        path,
        'some records would have the same values as another one, which is unique',
      );
    throw e;
  }
  return out;
}

type Checked = ValueMove & { value: unknown };

/** The new values as the database takes them. */
function checked(path: string, field: Field, moves: readonly ValueMove[]): Checked[] {
  if (field.live) return refuse(path, `it follows ${field.fetch!}: move that one`);
  if (field.computed !== undefined || field.rollup) return refuse(path, 'it is computed');
  if (!FILLS.includes(field.type))
    return refuse(path, `a ${field.type} field is not filled this way: data import does it`);
  if (new Set(moves.map((m) => m.from)).size < moves.length)
    return refuse(path, 'one old value has two new ones');
  const options = field.options?.map((o) => o.value);
  return moves.map((m) => {
    if (m.from && !options)
      return refuse(
        path,
        `a ${field.type} field has no options that go; =<value> fills empty ones`,
      );
    if (m.from && options!.includes(m.from))
      return refuse(path, `'${m.from}' is still an option; only what the spec lacks is moved`);
    const given =
      field.type === 'multiselect'
        ? m.to.split(',').map((x) => x.trim())
        : field.type === 'bool' && /^(true|false)$/.test(m.to)
          ? m.to === 'true'
          : m.to;
    const plain: Field = { ...field, required: true, readonly: false };
    const { values, issues } = validateRecord(
      { name: '', fields: [plain] } as unknown as Parameters<typeof validateRecord>[0],
      { [field.name]: given },
      'update',
      { system: true },
    );
    if (issues[0]) return refuse(path, issues[0].message);
    return { ...m, value: values[field.name] };
  });
}

type Move = Checked & { beside: { field: Field; value: unknown; column: string }[] };

/** Every move of one field: a record that several of them change gets one line of history. */
async function moveAll(
  tx: Db,
  model: SpecModel,
  schema: string,
  of: { object: string; table: string; child: boolean },
  field: Field,
  at: { table: Table; column: Column },
  moves: readonly Move[],
  userId: string | undefined,
): Promise<MovedValues[]> {
  const T = ident(schema, at.table.name);
  const C = ident(at.column.name);
  const main = of.child ? ident(schema, at.table.parent!.table) : T;
  const id = unsafeRaw(of.child ? 'parent_id' : 'id');
  const out = moves.map(({ from, to, set }): MovedValues => ({
    ...{ from, to, ...(set ? { set } : {}) },
    ...{ count: 0, deleted: 0 },
  }));
  const any = sql`(${join(
    moves.map((m) => hasSql(C, field, m.from)),
    ' OR ',
  )})`;
  let last: string | undefined;
  for (;;) {
    const rows = await tx.query<{ id: string }>(sql`SELECT DISTINCT ${id} AS id FROM ${T}
      WHERE ${any}${last ? sql` AND ${id} > ${last}::uuid` : sql``} ORDER BY 1 LIMIT ${BATCH}`);
    if (!rows.length) return out;
    last = rows.at(-1)!.id;
    const ids = rows.map((r) => r.id);
    const values = async () =>
      new Map(
        of.child
          ? []
          : (
              await tx.query<{ id: string; v: unknown }>(
                sql`SELECT id, ${C} AS v FROM ${T} WHERE id = ANY(${ids}::uuid[])`,
              )
            ).map((r) => [r.id, r.v] as const),
      );
    const before = await values();
    // The rows of these records that change, by their number in the record.
    const rowsNow = async () =>
      of.child
        ? await tx.query<{ id: string; of: string; n: number; v: unknown }>(sql`SELECT * FROM (
            SELECT id, parent_id AS of, ${C} AS v,
              (row_number() OVER (PARTITION BY parent_id ORDER BY idx))::int AS n
            FROM ${T} WHERE parent_id = ANY(${ids}::uuid[])) x ORDER BY of, n`)
        : [];
    const were = await rowsNow();
    // Read before any of them runs: what one move writes is no old value of another.
    const hit: string[][] = [];
    for (const m of moves)
      hit.push(
        (
          await tx.query<{ id: string }>(sql`SELECT DISTINCT ${id} AS id FROM ${T}
            WHERE ${id} = ANY(${ids}::uuid[]) AND ${hasSql(C, field, m.from)}`)
        ).map((r) => r.id),
      );
    const also = new Map<string, Record<string, [unknown, unknown]>>();
    for (const [i, m] of moves.entries()) {
      if (!hit[i]!.length) continue;
      for (const a of m.beside) {
        const A = ident(a.column);
        const old = await tx.query<{ id: string; v: unknown }>(
          sql`SELECT id, ${A} AS v FROM ${T} WHERE id = ANY(${hit[i]!}::uuid[]) AND ${A} IS DISTINCT FROM ${valueSql(a.value)}`,
        );
        for (const r of old) {
          const has = also.get(r.id) ?? {};
          const first = own(has, a.field.name)?.[0] ?? r.v;
          also.set(r.id, { ...has, [a.field.name]: [first, a.value] });
        }
        await tx.query(
          sql`UPDATE ${T} SET ${A} = ${valueSql(a.value)} WHERE id = ANY(${hit[i]!}::uuid[])`,
        );
      }
      await tx.query(sql`UPDATE ${T} SET ${C} = ${movedSql(C, field, m.from, m.value)}
        WHERE ${id} = ANY(${hit[i]!}::uuid[]) AND ${hasSql(C, field, m.from)}`);
    }
    const after = await values();
    const told = new Map<string, LineChange[]>();
    for (const [i, r] of (await rowsNow()).entries()) {
      const was = were[i]!.v;
      if (JSON.stringify(was) === JSON.stringify(r.v)) continue;
      const list = told.get(r.of) ?? [];
      list.push({ n: r.n, was: { [field.name]: was }, is: { [field.name]: r.v } });
      told.set(r.of, list);
    }
    const docs = await tx.query<{ id: string; tenant_id: string; gone: boolean }>(
      sql`UPDATE ${main} SET version = version + 1, updated_at = now(), updated_by = ${userId ?? null}
        WHERE id = ANY(${ids}::uuid[]) RETURNING id, tenant_id, deleted_at IS NOT NULL AS gone`,
    );
    const lines = of.child
      ? new Map(
          (
            await tx.query<{ id: string; n: number }>(sql`SELECT parent_id AS id, count(*)::int AS n
              FROM ${T} WHERE parent_id = ANY(${ids}::uuid[]) GROUP BY 1`)
          ).map((r) => [r.id, r.n]),
        )
      : undefined;
    for (const d of docs) {
      const n = lines?.get(d.id);
      await writeAudit(tx, {
        tenantId: d.tenant_id,
        userId,
        app: model.app.name,
        object: of.object,
        recordId: d.id,
        action: 'update',
        // As after any other change of a row (D-035).
        changes: lines
          ? { [of.table]: [n, n, keptLines(told.get(d.id) ?? [])] }
          : { [field.name]: [before.get(d.id) ?? null, after.get(d.id)], ...also.get(d.id) },
      });
    }
    const gone = new Set(docs.filter((d) => d.gone).map((d) => d.id));
    for (const [i, h] of hit.entries()) {
      out[i]!.count += h.length;
      out[i]!.deleted += h.filter((x) => gone.has(x)).length;
    }
  }
}

const own = <T>(of: Record<string, T>, name: string): T | undefined =>
  Object.hasOwn(of, name) ? of[name] : undefined;
