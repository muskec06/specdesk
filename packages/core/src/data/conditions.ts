// SPDX-License-Identifier: AGPL-3.0-or-later
/** Query conditions and permission row rules as SQL, shared by every read path. */
import type { FilterContext, ObjectDef } from '@specdesk/spec';
import { ident, join, sql, unsafeRaw, type Identifier, type Sql } from '../db/sql.js';
import type { Table } from '../schema/physical.js';
import { linkedCondition } from './linked.js';
import type { Access } from './permissions.js';
import { parseQuery, type Condition } from './query.js';

const SQL_OPS = { eq: '=', ne: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' } as const;

/** The value of a group as text; a period is its first day on the clock of the app. */
export const groupKey = (value: Sql | Identifier, type: string, by?: string, zone = 'UTC'): Sql => {
  if (!by) return sql`${value}::text`;
  const at = type.startsWith('timestamp')
    ? sql`${value} AT TIME ZONE ${zone}`
    : sql`${value}::timestamp`;
  if (by === 'weekday') return sql`to_char(${at}, 'ID')`;
  if (by === 'hour') return sql`to_char(${at}, 'HH24')`;
  return sql`to_char(date_trunc(${by}, ${at}), 'YYYY-MM-DD')`;
};

/** Whose history `was` asks. */
export interface HistoryOf {
  tenantId: string;
  app: string;
  object: string;
  /** The records whose history the caller sees (D-195); absent: all. */
  seen?: Sql | undefined;
}

/** SQL for one condition; `type` is the column type for array casts. */
export function condition(
  c: Condition,
  type: string,
  col: Sql | Identifier = ident(c.field),
  colOf: (field: string) => Sql | Identifier = (f) => ident(f),
  /** Without it `was` finds nothing. */
  of?: HistoryOf,
): Sql {
  switch (c.op) {
    case 'was': {
      if (!of) return sql`false`;
      // The state of now counts too: a record may be older than its history. Each line of the
      // history names the state before and the one after, as the funnel counts them.
      const was = sql`(${col} = ANY(${c.value}::text[]) OR ${of.seen ? sql`(${of.seen}) AND ` : sql``}${colOf('id')} IN (
        SELECT a.record_id FROM sd_core.audit a
        WHERE a.tenant_id = ${of.tenantId} AND a.app = ${of.app} AND a.object = ${of.object}
          AND (a.changes -> ${c.field} ->> 0 = ANY(${c.value}::text[])
            OR a.changes -> ${c.field} ->> 1 = ANY(${c.value}::text[]))))`;
      return c.not ? sql`${was} IS NOT TRUE` : was;
    }
    case 'part':
      return sql`${groupKey(col, type, c.part, c.zone)} = ANY(${c.value}::text[])`;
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
      const q = parseQuery(def, new URLSearchParams(r.where), ctx, 'rule');
      if (Array.isArray(q) || !q.where?.length || q.sort || q.assignedToMe || q.current)
        return sql`false`;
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
