// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Row rules through a link (`where: trainer.user=$user`, D-278): as SQL for the lists, and as
 * values next to a record for the checks on one record. A record without the values meets no
 * such rule, so a check that forgets to load them refuses.
 */
import { allows, type Access, type Field, type FilterContext } from '@specdesk/spec';
import type { LinkedField, ObjectDef } from '@specdesk/spec';
import { ident, join, sql, type Identifier, type Sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { appSchema, sqlType } from '../schema/physical.js';
import type { Condition } from './query.js';
import { isUuid } from './uuid.js';

/**
 * SQL for a condition on a path. Asked as "the link is one of these records", so that the
 * database looks them up once and uses the index of the link; the negative ones ask the
 * opposite, as an empty link meets them.
 */
export function linkedCondition(
  c: Condition,
  l: LinkedField,
  colOf: (field: string) => Sql | Identifier,
  condition: (c: Condition, type: string, col: Identifier) => Sql,
  /** What else must be true of the records of an object on the way: those the caller may read. */
  only: (object: string) => readonly Sql[] = () => [],
): Sql {
  const via = l.via ?? [];
  const way = c.field.split('.');
  const names = way.slice(l.rows ? via.length + 1 : 0);
  const [ask, not] = positive(c);
  let met = condition(ask, sqlType({ type: l.type } as Field), ident(names.at(-1)!));
  for (let i = l.links.length - 1; i >= 0; i--)
    met = sql`${i || l.rows ? ident(names[i]!) : colOf(names[0]!)} IN (SELECT id FROM ${ident(appSchema(l.app), l.links[i]!)} WHERE ${join([met, ...only(l.links[i]!)], ' AND ')})`;
  if (l.rows) {
    // The record itself, or the one its links lead to.
    const own = via.length ? (f: string) => ident(f) : colOf;
    met = l.rows.parts
      ? // Deleted along with its record it still says who may bring both back.
        sql`(${own('id')}, coalesce(${own('deleted_at')}, 'infinity')) IN (SELECT ${ident(l.rows.by)}, coalesce(deleted_at, 'infinity')
          FROM ${ident(appSchema(l.app), l.rows.table)} WHERE ${met}${l.rows.parts.amend ? sql` AND replaced_by IS NULL` : sql``})`
      : sql`${own('id')} IN (SELECT ${ident(l.rows.by)} FROM ${ident(appSchema(l.app), l.rows.table)} WHERE ${met})`;
    for (let i = via.length - 1; i >= 0; i--)
      met = sql`${i ? ident(way[i]!) : colOf(way[0]!)} IN (SELECT id FROM ${ident(appSchema(l.app), via[i]!)} WHERE ${join([met, ...only(via[i]!)], ' AND ')})`;
  }
  return not ? sql`(${met}) IS NOT TRUE` : met;
}

function positive(c: Condition): [Condition, boolean] {
  if (c.op === 'ne') return [{ ...c, op: 'eq' }, true];
  if (c.op === 'null' && c.value) return [{ ...c, value: false }, true];
  if (c.op === 'days' && c.not) return [{ field: c.field, op: 'days', value: c.value }, true];
  return [c, false];
}

/** A column of the rows of a table: as the record has them, else as they are stored now. */
async function rowsIn(
  tx: Db,
  l: LinkedField & { rows: object },
  name: string,
  column: string,
  docs: readonly Readonly<Record<string, unknown>>[],
): Promise<{ of: number; value: unknown }[]> {
  const ids = docs.flatMap((d) => (!Array.isArray(d[name]) && isUuid(d['id']) ? [d['id']] : []));
  const by = ident(l.rows.by);
  const stored = ids.length
    ? await tx.query<{ of: string; v: unknown }>(sql`SELECT p.${by} AS of, p.${ident(column)} AS v
        FROM ${ident(appSchema(l.app), l.rows.table)} p${
          l.rows.parts
            ? sql` JOIN ${ident(appSchema(l.app), l.rows.parts.of)} o ON o.id = p.${by}
                AND o.deleted_at IS NOT DISTINCT FROM p.deleted_at`
            : sql``
        }
        WHERE p.${by} = ANY(${ids}::uuid[])${l.rows.parts?.amend ? sql` AND p.replaced_by IS NULL` : sql``}`)
    : [];
  return docs.flatMap((d, of) => {
    const own = d[name];
    return Array.isArray(own)
      ? (own as Record<string, unknown>[]).map((r) => ({ of, value: r[column] }))
      : stored.filter((r) => r.of === d['id']).map((r) => ({ of, value: r.v }));
  });
}

/** What stands in `column` of the records `at` names, in their order; null where there is none. */
async function follow(
  tx: Db,
  table: Identifier,
  column: string,
  at: readonly unknown[],
): Promise<unknown[]> {
  const ids = [...new Set(at.filter(isUuid))];
  const rows = ids.length
    ? await tx.query<{ id: string; v: unknown }>(
        sql`SELECT id, ${ident(column)} AS v FROM ${table} WHERE id = ANY(${ids}::uuid[])`,
      )
    : [];
  const by = new Map(rows.map((r) => [r.id, r.v]));
  return at.map((id) => by.get(id as string) ?? null);
}

/** Copies of the records with the values the rules of their object read over links. */
export async function withLinked<T extends Readonly<Record<string, unknown>>>(
  tx: Db,
  def: ObjectDef,
  docs: readonly T[],
): Promise<Record<string, unknown>[]> {
  const out = docs.map((d): Record<string, unknown> => ({ ...d }));
  for (const [path, l] of Object.entries(def.linked ?? {})) {
    const way = path.split('.');
    const via = l.via ?? [];
    const [link = '', ...rest] = way.slice(l.rows ? via.length + 1 : 0);
    const table = (object: string) => ident(appSchema(l.app), object);
    // The records whose rows are asked: these, or those their links lead to.
    let hosts: readonly Readonly<Record<string, unknown>>[] = docs;
    if (via.length) {
      let ids = docs.map((d) => d[way[0]!]);
      for (const [i, object] of via.slice(0, -1).entries())
        ids = await follow(tx, table(object), way[i + 1]!, ids);
      hosts = ids.map((id) => ({ id }));
    }
    const rows = l.rows
      ? await rowsIn(tx, { ...l, rows: l.rows }, way[via.length]!, link, hosts)
      : undefined;
    // Each value with the record it is of: a table gives several.
    const from = rows?.map((r) => r.of) ?? docs.map((_, k) => k);
    let at = rows?.map((r) => r.value) ?? docs.map((d) => d[link]);
    for (const [i, object] of l.links.entries()) at = await follow(tx, table(object), rest[i]!, at);
    if (rows) {
      docs.forEach((d, k) => {
        if (!via.length || Object.hasOwn(d, way[0]!)) out[k]![path] = [];
      });
      at.forEach((v, n) => {
        const all = out[from[n]!]![path] as unknown[] | undefined;
        if (all && v !== null && v !== undefined && !all.includes(v)) all.push(v);
      });
      continue;
    }
    docs.forEach((d, k) => {
      // A link this caller cannot see: no value, so the rule is not met.
      if (Object.hasOwn(d, link)) out[k]![path] = at[k];
    });
  }
  return out;
}

/** `allows` for one record, with what its rules read over links. */
export async function covers(
  tx: Db,
  def: ObjectDef,
  a: Access,
  doc: Readonly<Record<string, unknown>>,
  ctx: FilterContext,
): Promise<boolean> {
  if (typeof a === 'string' || !def.linked) return allows(def, a, doc, ctx);
  return allows(def, a, (await withLinked(tx, def, [doc]))[0]!, ctx);
}
