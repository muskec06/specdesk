// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Groups over links (`session.course.name`, D-285): the linked records joined to a report. What
 * the caller may not read of them is as empty as a link that is not set, so the rows still count.
 */
import {
  FAR_LINKS,
  farField,
  fillFar,
  modelFor,
  type Field,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec';
import { ident, join, sql, type Identifier, type Sql } from '../db/sql.js';
import type { Table } from '../schema/physical.js';
import { DataError } from './errors.js';
import { access, withinLimits } from './permissions.js';
import type { Ctx, RecordService } from './records.js';

/** Records with the values `paths` name over links, as far as the caller may read them. */
export function readFar<T extends Readonly<Record<string, unknown>>>(
  records: RecordService,
  model: SpecModel,
  ctx: Ctx,
  def: ObjectDef,
  rows: readonly T[],
  paths: readonly string[],
): Promise<T[]> {
  const { objects } = modelFor(model, ctx.roles);
  return fillFar(objects, def, rows, paths, async (object, ids) => {
    const target = objects.find((o) => o.name === object)!;
    if (!withinLimits(ctx, object, 'read') || access(target, ctx.roles, 'read') === 'none')
      return [];
    const where = [{ field: 'id', op: 'in' as const, value: ids }];
    return (await records.list(ctx, object, { where, limit: ids.length })).rows;
  });
}

export interface FarColumns {
  joins: Sql[];
  /** Path → its column, the type of that, and the field. */
  fields: Map<string, { col: Sql; type: string; def: Field }>;
}

export function joinFar(
  paths: readonly string[],
  def: ObjectDef,
  o: {
    /** The app as the caller sees it: fields hidden from them are not there. */
    objects: readonly ObjectDef[];
    tableOf: (object: string) => Table;
    ref: (t: Table) => Sql;
    tenant: string;
    /** The records of an object the caller may read, as a condition; undefined: all. */
    scope: (object: string, colOf: (field: string) => Sql | Identifier) => Sql | undefined;
  },
): FarColumns {
  const joins: Sql[] = [];
  const fields: FarColumns['fields'] = new Map();
  /** Way of links → the name of its join; two groups over one link share it. */
  const known = new Map<string, string>();
  for (const path of paths) {
    const f = farField(o.objects, def, path);
    if (!f) continue;
    // One more than a view may name: the title of a link at its end.
    if (f.links.length > FAR_LINKS + 1)
      throw new DataError(def.name, 'DA005', `a path goes over more than ${FAR_LINKS} links`);
    let from = 'sd_p';
    let way = '';
    for (const l of f.links) {
      way += `.${l.name}`;
      let as = known.get(way);
      if (as === undefined) {
        known.set(way, (as = `sd_l${known.size}`));
        const at = as;
        const colOf = (name: string): Sql => sql`${ident(at, name)}`;
        const scope = o.scope(l.to, colOf);
        joins.push(
          sql`LEFT JOIN ${o.ref(o.tableOf(l.to))} ${ident(at)} ON ${join(
            [
              sql`${colOf('id')} = ${ident(from, l.name)}`,
              sql`${colOf('tenant_id')} = ${o.tenant}`,
              sql`${colOf('deleted_at')} IS NULL`,
              ...(scope ? [scope] : []),
            ],
            ' AND ',
          )}`,
        );
      }
      from = as;
    }
    const name = path.slice(path.lastIndexOf('.') + 1);
    const table = o.tableOf(f.links.at(-1)!.to);
    fields.set(path, {
      col: sql`${ident(from, name)}`,
      type: table.columns.find((c) => c.name === name)?.type ?? 'text',
      def: f.field,
    });
  }
  return { joins, fields };
}
