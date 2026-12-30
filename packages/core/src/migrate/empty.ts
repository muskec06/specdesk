// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Records that are empty where the spec makes it look as if they were not (faz-38/06, D-372): in a
 * field that gets a `default`, which only new records take, and in a yes/no field that a view asks
 * for `=false`, which an empty one is not.
 */
import { filterTerms, type Field, type SpecModel } from '@specdesk/spec';
import { ident, sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { PhysicalSchema } from '../schema/physical.js';
import { placeNow } from './move-values.js';
import { readSnapshot } from './store.js';

export interface EmptyValues {
  /** `<object>.<field>`, or `<object>.<table>.<field>`. */
  path: string;
  count: number;
  why: 'default' | 'false';
  /** What fills them; undefined for a default that is worked out, as today. */
  value?: string;
  /** Whether new records get a value. */
  preset: boolean;
}

export async function countEmpty(
  db: Db,
  model: SpecModel,
  next: PhysicalSchema,
): Promise<EmptyValues[]> {
  const old = await readSnapshot(db, next.schema);
  if (!old) return [];
  const asked = askedFalse(model);
  const out: EmptyValues[] = [];
  const look = async (path: string, table: string, f: Field) => {
    if (f.computed !== undefined || f.rollup || f.live) return;
    const column = next.tables
      .find((t) => t.name === table)
      ?.columns.find((c) => c.name === f.name);
    if (!column) return;
    const at = placeNow(old, next, table, f.name);
    const got = column.preset !== undefined && at?.column.preset === undefined;
    const no = f.type === 'bool' && asked.has(path);
    // A required one is filled by the migration.
    if (!column.nullable || (!got && !no)) return;
    // A column still to come is empty everywhere.
    const there =
      at?.table ??
      old.tables.find((t) => t.name === table) ??
      old.tables.find((t) => t.name === next.tables.find((x) => x.name === table)?.renamedFrom);
    if (!there) return;
    const [r] = await db.query<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM ${ident(next.schema, there.name)}
        ${at ? sql`WHERE ${ident(at.column.name)} IS NULL` : sql``}`,
    );
    if (!r?.n) return;
    const worked =
      (f.type === 'date' && f.default === 'today') ||
      (f.type === 'datetime' && f.default === 'now');
    const value = got ? (worked ? undefined : String(f.default)) : 'false';
    out.push({
      path,
      count: r.n,
      why: got ? 'default' : 'false',
      ...(value === undefined ? {} : { value }),
      preset: f.default !== undefined,
    });
  };
  for (const o of model.objects)
    for (const f of o.fields)
      if (f.type !== 'table') await look(`${o.name}.${f.name}`, o.name, f);
      else
        for (const c of f.fields ?? [])
          await look(`${o.name}.${f.name}.${c.name}`, `${o.name}__${f.name}`, c);
  return out;
}

/** `<object>.<field>` that a list, chart or block of the app filters by `=false`. */
function askedFalse(model: SpecModel): Set<string> {
  const out = new Set<string>();
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (typeof x !== 'object' || x === null) return;
    const { object, filter } = x as Record<string, unknown>;
    if (typeof object === 'string' && typeof filter === 'string')
      for (const t of filterTerms(filter))
        if (t.key !== undefined && t.op === 'eq' && t.value === 'false')
          out.add(`${object}.${t.field}`);
    Object.values(x).forEach(walk);
  };
  walk(model.views);
  walk(model.pages);
  return out;
}
