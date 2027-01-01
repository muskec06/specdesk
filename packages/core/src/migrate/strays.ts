// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the platform keeps under names the spec does not have (faz-41/01): of an object or field that
 * has gone, or that got another name before migrations took it along. Which one, only a person can
 * say; where the records are, the database can.
 */
import { COPY_OF } from '../data/audit.js';
import type { SpecModel } from '@specdesk/spec';
import { ident, sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { physicalOf } from '../data/records.js';
import { MIGRATE_LOCK } from './store.js';
import { moveNames, NAMED_TABLES, type Renamed } from './names.js';

export interface Stray {
  object: string;
  /** The field; without it the object itself. */
  field?: string;
  /** Rows of the platform with that name; for a field entries of the history. */
  rows: number;
  /** The object that has records with these histories. */
  now?: string;
}

/** Entries may say these beside the fields. */
const PLATFORM_WORDS = new Set(['record_name', 'replaced_by', COPY_OF]);

/** `fields: false` leaves those out: it reads every entry of the history to find them. */
export async function findStrays(
  db: Db,
  model: SpecModel,
  opts: { fields?: boolean } = {},
): Promise<Stray[]> {
  const app = model.app.name;
  const names = model.objects.map((o) => o.name);
  const count = new Map<string, number>();
  for (const t of [...NAMED_TABLES, 'audit'])
    for (const r of await db.query<{ object: string; n: number }>(sql`
      SELECT object, count(*)::int AS n FROM ${ident('sd_core', t)}
      WHERE app = ${app} AND object <> ALL(${names}::text[]) AND object NOT LIKE '\\_%'
      GROUP BY object`))
      count.set(r.object, (count.get(r.object) ?? 0) + r.n);
  const { schema } = physicalOf(model);
  const out: Stray[] = [];
  for (const [object, rows] of [...count].sort(([a], [b]) => a.localeCompare(b))) {
    let now: string | undefined;
    let most = 0;
    for (const name of names) {
      const [r] = await db.query<{ n: number }>(sql`SELECT count(*)::int AS n
        FROM sd_core.audit_heads h JOIN ${ident(schema, name)} d ON d.id = h.record_id
        WHERE h.app = ${app} AND h.object = ${object}`);
      if (r!.n > most) [now, most] = [name, r!.n];
    }
    out.push({ object, rows, ...(now === undefined ? {} : { now }) });
  }
  if (opts.fields === false) return out;
  for (const r of await db.query<{ object: string; field: string; n: number }>(sql`
    SELECT a.object, k AS field, count(*)::int AS n
    FROM sd_core.audit a, jsonb_object_keys(a.changes) k
    WHERE a.app = ${app} AND a.object = ANY(${names}::text[]) GROUP BY 1, 2 ORDER BY 1, 2`)) {
    const def = model.objects.find((o) => o.name === r.object)!;
    if (PLATFORM_WORDS.has(r.field) || def.fields.some((f) => f.name === r.field)) continue;
    out.push({ object: r.object, field: r.field, rows: r.n });
  }
  return out;
}

/**
 * Gives what stands under a name nobody has to an object or a field of today: `hall` to `venue`,
 * `venue.size` to `seats`. The text says what is wrong with one; then nothing is done.
 */
export async function giveNames(
  db: Db,
  model: SpecModel,
  gives: readonly { from: string; to: string }[],
): Promise<string | undefined> {
  const list = new Map<string, Renamed>();
  const of = (now: string) => {
    const r = list.get(now) ?? { was: now, now, fields: {}, rows: {} };
    list.set(now, r);
    return r;
  };
  const objects = new Map(model.objects.map((o) => [o.name, o]));
  for (const { from, to } of gives) {
    const [object = '', field, ...rest] = from.split('.');
    const def = objects.get(field === undefined ? to : object);
    if (!def || rest.length) return `no object '${field === undefined ? to : object}' in the spec`;
    if (field === undefined) {
      if (objects.has(object))
        return `'${object}' is an object of the spec: what it has is its own`;
      if (of(to).was !== to) return `'${to}' is given two names at once; one after the other`;
      of(to).was = object;
      continue;
    }
    const has = (name: string) => def.fields.some((f) => f.name === name);
    if (!has(to)) return `'${object}' has no field '${to}'`;
    if (has(field)) return `'${from}' is a field of the spec: what it has is its own`;
    of(object).fields[field] = to;
  }
  await db.transaction(async (tx) => {
    await tx.query(sql`SELECT pg_advisory_xact_lock(${MIGRATE_LOCK})`);
    await moveNames(tx, model, [...list.values()]);
  });
  return undefined;
}
