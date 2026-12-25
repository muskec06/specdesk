// SPDX-License-Identifier: AGPL-3.0-or-later
/** Query conditions and permission row rules as SQL, shared by every read path. */
import type { FilterContext, ObjectDef } from '@specdesk/spec';
import { ident, join, sql, unsafeRaw, type Identifier, type Sql } from '../db/sql.js';
import type { Table } from '../schema/physical.js';
import { linkedCondition } from './linked.js';
import type { Access } from './permissions.js';
import { parseQuery, type Condition } from './query.js';

const SQL_OPS = { eq: '=', ne: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' } as const;

/** SQL for one condition; `type` is the column type for array casts. */
export function condition(
  c: Condition,
  type: string,
  col: Sql | Identifier = ident(c.field),
  colOf: (field: string) => Sql | Identifier = (f) => ident(f),
): Sql {
  switch (c.op) {
    case 'search':
      // Every word somewhere in the search fields (D-186); select values compare as text. The
      // fields are matched as one text, 3x faster than an OR per field (D-191). Words hold no
      // white space, so none matches across the line break between two fields.
      return join(
        c.value.map((w) => sql`${haystack(c.fields, colOf)} ILIKE ${`%${escapeLike(w)}%`}`),
        ' AND ',
      );
    case 'null':
      return c.value ? sql`${col} IS NULL` : sql`${col} IS NOT NULL`;
    case 'in':
      return sql`${col} = ANY(${c.value}::${unsafeRaw(type)}[])`;
    case 'has':
      return sql`(${join(
        c.value.map((v) => sql`${col} @> ${JSON.stringify([v])}::jsonb`),
        ' OR ',
      )})`;
    case 'like': {
      const escaped = escapeLike(c.value).replace(/\*/g, '%');
      return sql`${col} ILIKE ${c.value.includes('*') ? escaped : `%${escaped}%`}`;
    }
    case 'days': {
      const any = join(
        c.value.map((s) =>
          s.to
            ? sql`(${col} >= ${s.from} AND ${col} < ${s.to})`
            : sql`${col} = ${s.from}::timestamptz`,
        ),
        ' OR ',
      );
      return c.not ? sql`(${any}) IS NOT TRUE` : sql`(${any})`;
    }
    case 'ne':
      return sql`${col} IS DISTINCT FROM ${c.value}`;
    default:
      return sql`${col} ${unsafeRaw(SQL_OPS[c.op])} ${c.value}`;
  }
}

/**
 * The search fields of a row as one text, one per line; empty fields count as ''. A single
 * field stays bare, so the planner keeps its column statistics. The search index is on this very
 * text (D-202), so a change here makes `db apply` build it again.
 */
export function haystack(fields: string[], colOf: (field: string) => Sql | Identifier): Sql {
  if (fields.length === 1) return sql`${colOf(fields[0]!)}::text`;
  const parts = fields.map((f) => sql`coalesce(${colOf(f)}::text, '')`);
  return sql`(${join(parts, " || E'\\n' || ")})`;
}

export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * The rows an access level covers, as a condition (D-195); undefined when it covers all. A rule
 * that cannot be applied covers nothing.
 */
export function rowCondition(
  def: ObjectDef,
  table: Table,
  a: Access,
  ctx: FilterContext,
  colOf: (field: string) => Sql | Identifier = (f) => ident(f),
): Sql | undefined {
  if (a === 'all') return undefined;
  if (a === 'none') return sql`false`;
  const rules = a.map((r): Sql => {
    const parts: Sql[] = [];
    if (r.own) parts.push(sql`${colOf('created_by')} = ${ctx.userId ?? null}`);
    if (r.where !== undefined) {
      const q = parseQuery(def, new URLSearchParams(r.where), ctx, true);
      if (Array.isArray(q) || !q.where?.length || q.sort || q.assignedToMe) return sql`false`;
      for (const c of q.where) {
        const l = def.linked?.[c.field];
        if (l) {
          parts.push(linkedCondition(c, l, colOf, condition));
          continue;
        }
        parts.push(
          condition(
            c,
            table.columns.find((x) => x.name === c.field)?.type ?? 'text',
            colOf(c.field),
            colOf,
          ),
        );
      }
    }
    return parts.length ? sql`(${join(parts, ' AND ')})` : sql`false`;
  });
  return sql`(${join(rules, ' OR ')})`;
}
