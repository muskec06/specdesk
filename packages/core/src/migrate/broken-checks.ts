// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * How many stored records break a rule between fields (faz-29/01, D-283). They stay as they are:
 * a rule is asked when a value it reads changes. One with today() or now() is not counted, as
 * its records get old by themselves. A text that does not fit its pattern (D-306) is one as well,
 * under the name `pattern of <field>`: a checks name has no spaces.
 */
import { brokenChecks, fits, timed, type SpecModel } from '@specdesk/spec';
import { ident, sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';
import type { PhysicalSchema } from '../schema/physical.js';

const BATCH = 500;

export interface BrokenCheck {
  object: string;
  check: string;
  count: number;
  /** The newest of them, by its number. */
  example: string;
  /** There can be more: only the newest `max` records were looked at. */
  more?: boolean;
}

/**
 * All tenants together, or one; before a migration a column that is still to come counts as empty
 * and a renamed one is read under its old name.
 */
export async function countBrokenChecks(
  db: Db,
  model: SpecModel,
  schema: PhysicalSchema,
  only: { object?: string; tenantId?: string; max?: number } = {},
): Promise<BrokenCheck[]> {
  const out: BrokenCheck[] = [];
  for (const object of model.objects) {
    if (only.object && object.name !== only.object) continue;
    const checks = (object.checks ?? []).filter((c) => !timed(c.must));
    const main = schema.tables.find((t) => t.object === object.name && !t.parent);
    const shaped = object.fields.flatMap((f) =>
      (f.fields ?? [f]).filter((c) => c.pattern).map((c) => ({ at: f.fields && f.name, f: c })),
    );
    if ((!checks.length && !shaped.length) || !main) continue;
    const there = async (table: string) => {
      const [r] = await db.query<{ yes: boolean }>(
        sql`SELECT to_regclass(${`"${schema.schema}"."${table}"`}) IS NOT NULL AS yes`,
      );
      return r!.yes;
    };
    if (!(await there(main.name))) continue;
    const children = [];
    for (const t of schema.tables)
      if (t.object === object.name && t.parent && (await there(t.name))) children.push(t);
    const def = { ...object, checks };
    const found = new Map<string, BrokenCheck>();
    let last: string | undefined;
    let seen = 0;
    let more = false;
    for (;;) {
      if (only.max !== undefined && seen >= only.max) {
        more = true;
        break;
      }
      const rows = await db.query(
        sql`SELECT * FROM ${ident(schema.schema, main.name)} WHERE deleted_at IS NULL${
          only.tenantId ? sql` AND tenant_id = ${only.tenantId}` : sql``
        }${last ? sql` AND id < ${last}` : sql``} ORDER BY id DESC LIMIT ${BATCH}`,
      );
      if (!rows.length) break;
      seen += rows.length;
      last = rows.at(-1)!['id'] as string;
      const byId = new Map<string, Row>(rows.map((r) => [r['id'] as string, { ...r }]));
      for (const c of children) {
        for (const r of byId.values()) r[c.parent!.field] = [];
        for (const r of await db.query(
          sql`SELECT * FROM ${ident(schema.schema, c.name)}
            WHERE parent_id = ANY(${[...byId.keys()]}::uuid[]) ORDER BY parent_id, idx`,
        ))
          (byId.get(r['parent_id'] as string)![c.parent!.field] as Row[]).push(r);
      }
      for (const t of [main, ...children])
        for (const c of t.columns) {
          if (!c.renamedFrom) continue;
          const at = t.parent?.field;
          for (const r of byId.values())
            for (const x of at ? (r[at] as Row[]) : [r]) x[c.name] ??= x[c.renamedFrom];
        }
      for (const r of byId.values())
        for (const name of [
          ...brokenChecks(def, r, undefined, new Date()).map((c) => c.name),
          ...shaped
            .filter(({ at, f }) =>
              (at ? ((r[at] ?? []) as Row[]) : [r]).some((x) => {
                const v = x[f.name];
                return typeof v === 'string' && v !== '' && fits(f.pattern!, v) !== 'yes';
              }),
            )
            .map(({ at, f }) => `pattern of ${at ? `${at}.` : ''}${f.name}`),
        ]) {
          const one = found.get(name);
          if (one) one.count++;
          else
            found.set(name, {
              object: object.name,
              check: name,
              count: 1,
              example: String(r['record_name']),
            });
        }
    }
    out.push(...[...found.values()].map((x) => (more ? { ...x, more } : x)));
  }
  return out;
}
