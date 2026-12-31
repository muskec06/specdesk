// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What steps and options were called (faz-38/05b, D-371). A migration notes the labels of the spec;
 * the history says one that has gone since by its last label, not by its name in the files.
 */
import { humanize, type I18nText, type ObjectDef, type SpecModel } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';

/** Labels of what an entry of the history names and the spec does not have any more. */
export interface OldNames {
  transition?: I18nText;
  /** Field → value → label. */
  options?: Record<string, Record<string, I18nText>>;
}

/** Notes the labels of this spec; those of what is not in it stay as they are. */
export async function keepNames(db: Db, model: SpecModel): Promise<void> {
  const rows = model.objects.flatMap((o) => [
    ...(o.workflow?.transitions ?? []).map((t) => ({
      object: o.name,
      field: '',
      name: t.name,
      label: t.label,
    })),
    ...o.fields.flatMap((f) =>
      (f.options ?? []).map((x) => ({
        object: o.name,
        field: f.name,
        name: x.value,
        label: x.label,
      })),
    ),
  ]);
  const insert = (some: typeof rows) => sql`
    INSERT INTO sd_core.old_names AS n (app, object, field, name, label)
    SELECT ${model.app.name}, r.object, r.field, r.name, r.label
    FROM jsonb_to_recordset(${JSON.stringify(some)}::jsonb)
      AS r(object text, field text, name text, label jsonb)
    ON CONFLICT (app, object, field, name)`;
  // One the platform made of the name says less than the last a person wrote.
  const byHand = (r: (typeof rows)[number]) =>
    Object.values(r.label).some((l) => l !== humanize(r.name));
  const [said, made] = [rows.filter(byHand), rows.filter((r) => !byHand(r))];
  if (said.length)
    await db.query(sql`${insert(said)} DO UPDATE SET label = excluded.label
      WHERE n.label <> excluded.label`);
  if (made.length) await db.query(sql`${insert(made)} DO NOTHING`);
}

/** A field may be named like something every object has, such as `constructor`. */
const own = <T>(of: Record<string, T> | undefined, name: string): T | undefined =>
  of && Object.hasOwn(of, name) ? of[name] : undefined;
const bare = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

interface Entry {
  transition?: string;
  changes?: Record<string, readonly unknown[]>;
  /** Values of a proposal. */
  values?: Record<string, unknown>;
}

/** For each entry the labels of what has gone; undefined where the spec knows everything. */
export async function oldNames(
  db: Db,
  app: string,
  def: ObjectDef,
  entries: readonly Entry[],
): Promise<(OldNames | undefined)[]> {
  const steps = new Set(def.workflow?.transitions.map((t) => t.name));
  const choices = def.fields.filter((f) => f.options);
  const gone = entries.map((e) => {
    const options = choices.flatMap((f) => {
      const known = new Set(f.options!.map((x) => x.value));
      return [...(own(e.changes, f.name) ?? []), own(e.values, f.name)]
        .flat()
        .filter((v): v is string => typeof v === 'string' && v !== '' && !known.has(v))
        .map((name) => ({ field: f.name, name }));
    });
    const step = e.transition !== undefined && !steps.has(e.transition) ? e.transition : undefined;
    return [...(step === undefined ? [] : [{ field: '', name: step }]), ...options];
  });
  if (!gone.some((g) => g.length)) return entries.map(() => undefined);
  const rows = await db.query<{ field: string; name: string; label: I18nText }>(sql`
    SELECT field, name, label FROM sd_core.old_names
    WHERE app = ${app} AND object = ${def.name}
      AND name = ANY(${[...new Set(gone.flat().map((g) => g.name))]}::text[])`);
  return gone.map((list) => {
    const out: OldNames = {};
    for (const g of list) {
      const label = rows.find((r) => r.field === g.field && r.name === g.name)?.label;
      if (!label) continue;
      if (g.field === '') out.transition = label;
      else ((out.options ??= bare())[g.field] ??= bare())[g.name] = label;
    }
    return Object.keys(out).length ? out : undefined;
  });
}
