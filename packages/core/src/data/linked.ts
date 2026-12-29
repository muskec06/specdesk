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
  const names = c.field.split('.');
  const [ask, not] = positive(c);
  let met = condition(ask, sqlType({ type: l.type } as Field), ident(names.at(-1)!));
  for (let i = l.links.length - 1; i >= 0; i--)
    met = sql`${i ? ident(names[i]!) : colOf(names[0]!)} IN (SELECT id FROM ${ident(appSchema(l.app), l.links[i]!)} WHERE ${join([met, ...only(l.links[i]!)], ' AND ')})`;
  return not ? sql`(${met}) IS NOT TRUE` : met;
}

function positive(c: Condition): [Condition, boolean] {
  if (c.op === 'ne') return [{ ...c, op: 'eq' }, true];
  if (c.op === 'null' && c.value) return [{ ...c, value: false }, true];
  if (c.op === 'days' && c.not) return [{ field: c.field, op: 'days', value: c.value }, true];
  return [c, false];
}

/** Copies of the records with the values the rules of their object read over links. */
export async function withLinked<T extends Readonly<Record<string, unknown>>>(
  tx: Db,
  def: ObjectDef,
  docs: readonly T[],
): Promise<Record<string, unknown>[]> {
  const out = docs.map((d): Record<string, unknown> => ({ ...d }));
  for (const [path, l] of Object.entries(def.linked ?? {})) {
    const [link = '', ...rest] = path.split('.');
    let at = docs.map((d) => d[link]);
    for (const [i, object] of l.links.entries()) {
      const ids = [...new Set(at.filter(isUuid))];
      const rows = ids.length
        ? await tx.query<{ id: string; v: unknown }>(sql`SELECT id, ${ident(rest[i]!)} AS v
            FROM ${ident(appSchema(l.app), object)} WHERE id = ANY(${ids}::uuid[])`)
        : [];
      const by = new Map(rows.map((r) => [r.id, r.v]));
      at = at.map((id) => by.get(id as string) ?? null);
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
